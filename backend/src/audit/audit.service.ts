import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Insertable, Kysely, SelectQueryBuilder } from "kysely";

import {
  AUDIT_KINDS,
  type Account,
  type AuditAction,
  type AuditEntry,
  type AuditKind,
  type AuditResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { containing } from "../shared/like.js";

const PAGE_SIZE = 50;
const KEEP_MS: number = 180 * 24 * 60 * 60 * 1000;

const logger: Logger = new Logger("Audit");

/** Never fails, as what it is about was already done. */
export async function writeAudit(
  database: Kysely<Database>,
  entry: Insertable<Database["audit"]>,
): Promise<void> {
  try {
    await database.insertInto("audit").values(entry).execute();
    await database
      .deleteFrom("audit")
      .where("createdAt", "<", new Date(Date.now() - KEEP_MS))
      .execute();
  } catch (error: unknown) {
    logger.error(`Couldn't write "${entry.action}" down: ${String(error)}`);
  }
}

/** Who did what, for admins. The names stay, also when something is deleted. */
@Injectable()
export class AuditService {
  constructor(@Inject(DATABASE) private readonly database: Kysely<Database>) {}

  /** To be called once it is done. Must not get passwords. */
  record(
    { username }: Pick<Account, "username">,
    action: AuditAction,
    target: string,
    detail: string | null = null,
  ): Promise<void> {
    return writeAudit(this.database, {
      actor: username,
      action,
      target,
      detail,
    });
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
