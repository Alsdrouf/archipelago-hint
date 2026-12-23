import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Kysely, SelectQueryBuilder } from "kysely";

import {
  AUDIT_KINDS,
  type AuditAction,
  type AuditActor,
  type AuditEntry,
  type AuditKind,
  type AuditResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { containing } from "../shared/like.js";

const PAGE_SIZE = 50;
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
  ): Promise<void> {
    try {
      await this.database
        .insertInto("audit")
        .values({ actor, action, target, detail })
        .execute();
      await this.database
        .deleteFrom("audit")
        .where("createdAt", "<", new Date(Date.now() - KEEP_MS))
        .execute();
    } catch (error: unknown) {
      this.logger.error(`Couldn't write "${action}" down: ${String(error)}`);
    }
  }

  async list(
    search: string,
    kind: AuditKind | null,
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
      matching = matching.where("action", "in", [...AUDIT_KINDS[kind]]);
    }
    const [entries, { total }] = await Promise.all([
      matching
        .selectAll()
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
