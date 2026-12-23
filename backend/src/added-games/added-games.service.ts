import type { Readable } from "node:stream";

import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Kysely, Selectable } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import {
  PENDING_APWORLDS_MAX,
  type Account,
  type Apworld,
  type ApworldDecision,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type { ApworldInfo, Catalog, CatalogGame } from "../runner/protocol.js";
import { RunnerClient } from "../rooms/runner-client.js";
import { newId } from "../shared/id.js";

type ApworldRow = Selectable<Database["apworld"]>;

const toFileName = (module: string): string => `${module}.apworld`;

function describeProblem(
  { module, state }: ApworldRow,
  { games, failures }: Catalog,
): string | null {
  if (state !== "approved") return null;
  if (failures[module] !== undefined) return failures[module];
  const own: CatalogGame[] = games.filter(
    (game: CatalogGame): boolean => game.module === module,
  );
  if (own.length === 0) return "It couldn't be loaded.";
  const [broken]: CatalogGame[] = own.filter(
    ({ isAvailable }: CatalogGame): boolean => !isAvailable,
  );
  if (!broken) return null;
  return broken.missingRoms.length > 0
    ? "It needs a ROM that this website doesn't have."
    : broken.problem;
}

/** The .apworld files that people send, and that admins approve. */
@Injectable()
export class AddedGamesService {
  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Admins see all of them, others their own and the approved ones. */
  async list(account: Account): Promise<Apworld[]> {
    const [rows, catalog] = await Promise.all([
      this.database
        .selectFrom("apworld")
        .leftJoin("user", "user.id", "apworld.userId")
        .selectAll("apworld")
        .select("user.displayUsername as uploader")
        .$if(account.role !== "admin", (query) =>
          query.where((expression) =>
            expression.or([
              expression("apworld.state", "=", "approved"),
              expression("apworld.userId", "=", account.id),
            ]),
          ),
        )
        .orderBy("apworld.createdAt", "desc")
        .execute(),
      this.runner.games(),
    ]);
    return rows.map((row): Apworld => ({
      id: row.id,
      fileName: toFileName(row.module),
      game: row.game,
      version: row.version,
      requirements: row.requirements,
      size: row.size,
      state: row.state,
      note: row.note,
      uploader: row.uploader,
      isOwn: row.userId === account.id,
      createdAt: row.createdAt.toISOString(),
      problem: describeProblem(row, catalog),
    }));
  }

  async add(account: Account, file: Readable): Promise<void> {
    if (account.role !== "admin") {
      const { count } = await this.database
        .selectFrom("apworld")
        .select(({ fn }) => fn.countAll<string>().as("count"))
        .where("userId", "=", account.id)
        .where("state", "=", "pending")
        .executeTakeFirstOrThrow();
      if (Number(count) >= PENDING_APWORLDS_MAX) {
        throw new ConflictException(
          `You already have ${count} files waiting for an admin.`,
        );
      }
    }
    const id: string = newId();
    const { requirements, ...info }: ApworldInfo =
      await this.runner.uploadApworld(id, file);
    await this.database
      .insertInto("apworld")
      .values({
        ...info,
        id,
        userId: account.id,
        requirements: JSON.stringify(requirements),
      })
      .execute();
    await this.audit.record(
      account,
      "apworld.add",
      toFileName(info.module),
      info.version && `Version ${info.version}`,
    );
  }

  private async find(id: string): Promise<ApworldRow> {
    const row: ApworldRow | undefined = await this.database
      .selectFrom("apworld")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!row) throw new NotFoundException("This file no longer exists.");
    return row;
  }

  /** Players need the approved ones for their own Archipelago. */
  async open(
    account: Account,
    id: string,
  ): Promise<{ name: string; file: Response }> {
    const { module, state, userId }: ApworldRow = await this.find(id);
    if (state === "rejected") {
      throw new NotFoundException("This file no longer exists.");
    }
    if (
      state === "pending" &&
      account.role !== "admin" &&
      userId !== account.id
    ) {
      throw new ForbiddenException("This file wasn't approved yet.");
    }
    return {
      name: toFileName(module),
      file: await this.runner.apworldFile(
        id,
        state === "approved" ? module : null,
      ),
    };
  }

  async decide(
    account: Account,
    id: string,
    { isApproved, note }: ApworldDecision,
  ): Promise<void> {
    const row: ApworldRow = await this.find(id);
    if (row.state !== "pending") {
      throw new ConflictException("Someone already decided about this file.");
    }
    if (!isApproved) {
      await this.setState(row, { state: "rejected", note: note ?? null });
      await this.runner.removeUpload(id);
      await this.audit.record(
        account,
        "apworld.reject",
        toFileName(row.module),
        note || null,
      );
      return;
    }
    const games: CatalogGame[] = await this.runner.approveApworld(
      id,
      row.module,
    );
    await this.setState(row, {
      state: "approved",
      note: null,
      // What it really is, rather than what it said.
      game: games.map(({ name }: CatalogGame): string => name).join(", "),
      version: games[0]?.version ?? row.version,
    });
    // It took the place of an older version.
    await this.database
      .deleteFrom("apworld")
      .where("module", "=", row.module)
      .where("state", "=", "approved")
      .where("id", "!=", id)
      .execute();
    await this.audit.record(
      account,
      "apworld.approve",
      toFileName(row.module),
      row.version && `Version ${row.version}`,
    );
  }

  private async setState(
    { id }: ApworldRow,
    values: Partial<Pick<ApworldRow, "state" | "note" | "game" | "version">>,
  ): Promise<void> {
    await this.database
      .updateTable("apworld")
      .set(values)
      .where("id", "=", id)
      .execute();
  }

  async remove(account: Account, id: string): Promise<void> {
    const { userId, module, state }: ApworldRow = await this.find(id);
    const isAdmin: boolean = account.role === "admin";
    if (!isAdmin && userId !== account.id) {
      throw new ForbiddenException("This is someone else's file.");
    }
    if (!isAdmin && state === "approved") {
      throw new ForbiddenException(
        "Only admins can remove it now, as rooms may use it.",
      );
    }
    if (state === "approved") await this.runner.removeApworld(module);
    else await this.runner.removeUpload(id);
    await this.database.deleteFrom("apworld").where("id", "=", id).execute();
    await this.audit.record(account, "apworld.remove", toFileName(module));
  }
}
