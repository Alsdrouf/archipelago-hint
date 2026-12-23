import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { sql, type Kysely, type SelectQueryBuilder } from "kysely";

import {
  AUDIT_KINDS,
  type AuditAction,
  type AuditActor,
  type AuditEntry,
  type AuditQuery,
  type AuditResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { toCondition } from "./audit-query.js";

const PAGE_SIZE = 50;
const DETAIL_MAX = 500;
/** The same thing again within this time is counted, instead of listed again. */
const REPEAT_MS: number = 60 * 60 * 1000;
const KEEP_MS: number = 180 * 24 * 60 * 60 * 1000;

/** What an entry can lead to, by the first part of its action. */
const SUBJECTS = {
  room: "room",
  player: "roomEntry",
  apworld: "apworld",
} as const;
type SubjectTable = (typeof SUBJECTS)[keyof typeof SUBJECTS];
const REMOVALS: readonly AuditAction[] = [
  "room.delete",
  "player.remove",
  "apworld.remove",
];

/** Something with an id, so that the entry can lead to it. */
export type Subject = {
  /** Null for a player, who has none. */
  id: string | null;
  name: string;
  /** Where it is, when it isn't a room itself. */
  roomId?: string;
};

function subjectTable(action: AuditAction): SubjectTable | null {
  const [kind = ""]: string[] = action.split(".");
  return kind in SUBJECTS ? SUBJECTS[kind as keyof typeof SUBJECTS] : null;
}

/** What happened with the rooms and games. The names stay after deleting. */
@Injectable()
export class AuditService {
  private readonly logger: Logger = new Logger("Audit");

  constructor(@Inject(DATABASE) private readonly database: Kysely<Database>) {}

  /**
   * To be called once it is done, so it never fails. Must not get passwords.
   */
  async record(
    actor: AuditActor,
    action: AuditAction,
    target: string | Subject,
    detail: string | null = null,
    /** When it happened, if that isn't now. */
    createdAt?: Date,
  ): Promise<void> {
    const subject: Subject =
      typeof target === "string" ? { id: null, name: target } : target;
    const roomId: string | null =
      subject.roomId ?? (subjectTable(action) === "room" ? subject.id : null);
    try {
      await this.database
        .insertInto("audit")
        .values({
          actor,
          action,
          target: subject.name,
          subjectId: subject.id,
          // The room can be gone by now.
          roomId: sql<
            string | null
          >`(select id from room where id = ${roomId})`,
          detail: detail?.slice(0, DETAIL_MAX) ?? null,
          ...(createdAt && { createdAt }),
        })
        .execute();
      await this.database
        .deleteFrom("audit")
        // The log of a room stays as long as the room.
        .where("roomId", "is", null)
        .where((expression) =>
          expression.or([
            expression("createdAt", "<", new Date(Date.now() - KEEP_MS)),
            expression("action", "in", [...AUDIT_KINDS.commands]),
          ]),
        )
        .execute();
    } catch (error: unknown) {
      // Not an error, as those are written down here too.
      this.logger.warn(`Couldn't write "${action}" down: ${String(error)}`);
    }
  }

  /**
   * For what can happen again and again, such as wrong passwords. It keeps one entry
   * with the last time and detail, so that nobody can bury the others.
   */
  async count(
    actor: AuditActor,
    action: AuditAction,
    target: string,
    detail: string | null = null,
  ): Promise<void> {
    try {
      const { numUpdatedRows } = await this.database
        .updateTable("audit")
        .set({
          count: sql`count + 1`,
          createdAt: sql`now()`,
          detail: detail?.slice(0, DETAIL_MAX) ?? null,
        })
        .where("id", "=", (query) =>
          query
            .selectFrom("audit")
            .select("id")
            .where("actor", "=", actor)
            .where("action", "=", action)
            .where("target", "=", target)
            .where("createdAt", ">", new Date(Date.now() - REPEAT_MS))
            .orderBy("id", "desc")
            .limit(1),
        )
        .executeTakeFirst();
      if (numUpdatedRows > 0n) return;
    } catch (error: unknown) {
      this.logger.warn(`Couldn't count "${action}": ${String(error)}`);
      return;
    }
    await this.record(actor, action, target, detail);
  }

  async list(
    query: AuditQuery,
    page: number,
    /** Only what happened in this room, with the commands of its players. */
    roomId: string | null = null,
  ): Promise<AuditResponse> {
    let matching: SelectQueryBuilder<Database, "audit", object> = this.database
      .selectFrom("audit")
      .where(toCondition(query));
    matching =
      roomId === null
        ? matching
            .where("action", "not in", [...AUDIT_KINDS.commands])
            .where("createdAt", ">=", new Date(Date.now() - KEEP_MS))
        : matching.where("roomId", "=", roomId);
    const [entries, { total }] = await Promise.all([
      matching
        .select([
          "id",
          "createdAt",
          "count",
          "actor",
          "action",
          "target",
          "subjectId",
          "detail",
        ])
        .orderBy("createdAt", "desc")
        .orderBy("id", "desc")
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
        .execute(),
      matching
        .select((expression) => expression.fn.countAll<string>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    const left: ReadonlySet<string> = await this.findLeft(entries);
    return {
      entries: entries.map(({ createdAt, subjectId, ...entry }): AuditEntry => {
        const table: SubjectTable | null = subjectTable(entry.action);
        let subject: AuditEntry["subject"] = null;
        if (REMOVALS.includes(entry.action)) subject = "deleted";
        else if (table !== null && subjectId !== null) {
          subject = left.has(`${table}:${subjectId}`) ? "there" : "deleted";
        }
        return { ...entry, subject, createdAt: createdAt.toISOString() };
      }),
      total: Number(total),
      pageSize: PAGE_SIZE,
    };
  }

  /** Which of what they are about still exists, as "table:id". */
  private async findLeft(
    entries: { action: AuditAction; subjectId: string | null }[],
  ): Promise<ReadonlySet<string>> {
    const left: Set<string> = new Set<string>();
    for (const table of Object.values(SUBJECTS)) {
      const ids: string[] = entries.flatMap(
        ({ action, subjectId }): string[] =>
          subjectId !== null && subjectTable(action) === table
            ? [subjectId]
            : [],
      );
      if (ids.length === 0) continue;
      // Those of settings are numbers.
      const { rows } = await sql<{ id: string }>`
        select id::text as id from ${sql.table(table)}
        where id::text in (${sql.join(ids)})
      `.execute(this.database);
      for (const { id } of rows) left.add(`${table}:${id}`);
    }
    return left;
  }

  /** What an entry is about. */
  async findSubject(
    entryId: number,
  ): Promise<{ table: SubjectTable; id: string }> {
    const entry = await this.database
      .selectFrom("audit")
      .select(["action", "subjectId"])
      .where("id", "=", entryId)
      .executeTakeFirst();
    const table: SubjectTable | null = entry
      ? subjectTable(entry.action)
      : null;
    if (table === null || !entry?.subjectId) {
      throw new NotFoundException("It isn't known what this entry is about.");
    }
    return { table, id: entry.subjectId };
  }
}
