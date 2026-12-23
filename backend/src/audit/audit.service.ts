import { Inject, Injectable, Logger } from "@nestjs/common";
import { sql, type Kysely, type SelectQueryBuilder } from "kysely";

import {
  AUDIT_KINDS,
  AUDIT_PROBLEMS,
  type AuditAction,
  type AuditActor,
  type AuditEntry,
  type AuditFilter,
  type AuditResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { containing } from "../shared/like.js";

const PAGE_SIZE = 50;
const DETAIL_MAX = 500;
/** The same thing again within this time is counted, instead of listed again. */
const REPEAT_MS: number = 60 * 60 * 1000;
const KEEP_MS: number = 180 * 24 * 60 * 60 * 1000;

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
    target: string,
    detail: string | null = null,
    /** When it happened, if that isn't now. */
    createdAt?: Date,
  ): Promise<void> {
    try {
      await this.database
        .insertInto("audit")
        .values({
          actor,
          action,
          target,
          detail: detail?.slice(0, DETAIL_MAX) ?? null,
          ...(createdAt && { createdAt }),
        })
        .execute();
      await this.database
        .deleteFrom("audit")
        .where("createdAt", "<", new Date(Date.now() - KEEP_MS))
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
    search: string,
    kind: AuditFilter | null,
    page: number,
  ): Promise<AuditResponse> {
    const pattern: string = containing(search);
    let matching: SelectQueryBuilder<Database, "audit", object> = this.database
      .selectFrom("audit")
      .where((expression) =>
        expression.or(
          (["actor", "target", "detail"] as const).map((column) =>
            expression(column, "ilike", pattern),
          ),
        ),
      );
    if (kind !== null) {
      matching = matching.where("action", "in", [
        ...(kind === "problems" ? AUDIT_PROBLEMS : AUDIT_KINDS[kind]),
      ]);
    }
    const [entries, { total }] = await Promise.all([
      matching
        .selectAll()
        .orderBy("createdAt", "desc")
        .orderBy("id", "desc")
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
        .execute(),
      matching
        .select((expression) => expression.fn.countAll<string>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    return {
      entries: entries.map(({ createdAt, ...entry }): AuditEntry => ({
        ...entry,
        createdAt: createdAt.toISOString(),
      })),
      total: Number(total),
      pageSize: PAGE_SIZE,
    };
  }
}
