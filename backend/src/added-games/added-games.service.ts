import type { Readable } from "node:stream";

import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Kysely, Selectable } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import type { Viewer } from "../auth/viewer.js";
import type { Apworld, ApworldDecision, ApworldReport } from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type { ApworldInfo, Catalog, CatalogGame } from "../runner/protocol.js";
import { RunnerClient } from "../rooms/runner-client.js";
import { AddressLimit } from "../shared/address-limit.js";
import { newId } from "../shared/id.js";

type ApworldRow = Selectable<Database["apworld"]>;

/** How many of one player can wait, and of everyone, as each takes space. */
const PLAYER_WAITING_MAX = 3;
const WAITING_MAX = 20;
/** How many files can come from one address in this time. */
const MAX_UPLOADS = 10;
const UPLOADS_MS: number = 60 * 60 * 1000;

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

function toApworld(row: ApworldRow, catalog: Catalog, isOwn: boolean): Apworld {
  return {
    id: row.id,
    state: row.state,
    note: row.note,
    isOwn,
    fileName: toFileName(row.module),
    game: row.game,
    version: row.version,
    requirements: row.requirements,
    size: row.size,
    createdAt: row.createdAt.toISOString(),
    problem: describeProblem(row, catalog),
  };
}

/** The .apworld files that people send, and that the admin approves. */
@Injectable()
export class AddedGamesService {
  private readonly uploads: AddressLimit = new AddressLimit(
    MAX_UPLOADS,
    UPLOADS_MS,
  );
  /** Of players, by who sends them. They aren't in the database yet. */
  private readonly sending: Set<string> = new Set<string>();

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** The admin sees all of them, players their own and the approved ones. */
  async list({ isAdmin, playerId }: Viewer): Promise<Apworld[]> {
    const [rows, catalog] = await Promise.all([
      this.database
        .selectFrom("apworld")
        .selectAll()
        .$if(!isAdmin, (query) =>
          query.where((expression) =>
            expression.or([
              expression("state", "=", "approved"),
              expression("playerId", "=", playerId),
            ]),
          ),
        )
        .orderBy("createdAt", "desc")
        .execute(),
      this.runner.games(),
    ]);
    return rows.map((row): Apworld =>
      toApworld(
        row,
        catalog,
        // Those of the admin have no player.
        row.playerId === playerId && isAdmin === (row.playerId === null),
      ),
    );
  }

  /** One of any state, for the admin. */
  async describe(id: string): Promise<Apworld> {
    const row: ApworldRow = await this.find(id);
    return toApworld(row, await this.runner.games(), row.playerId === null);
  }

  /** How many wait for the admin, of one player or of everyone. */
  async countWaiting(playerId?: string): Promise<number> {
    const { count } = await this.database
      .selectFrom("apworld")
      .select(({ fn }) => fn.countAll<string>().as("count"))
      .where("state", "=", "pending")
      .$if(playerId !== undefined, (query) =>
        query.where("playerId", "=", playerId ?? null),
      )
      .executeTakeFirstOrThrow();
    return Number(count);
  }

  /** Only reads the file. Nothing in it runs before the admin approves it. */
  async add(
    { address }: Viewer,
    playerId: string | null,
    file: Readable,
  ): Promise<string> {
    if (playerId === null) return this.receive(null, file);
    if (this.uploads.isReached(address)) {
      throw new HttpException(
        "Too many files came from here. Try again in an hour.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (this.sending.has(playerId)) {
      throw new ConflictException("Your last file is still being checked.");
    }
    this.uploads.count(address);
    this.sending.add(playerId);
    try {
      if ((await this.countWaiting(playerId)) >= PLAYER_WAITING_MAX) {
        throw new ConflictException(
          `You already have ${String(PLAYER_WAITING_MAX)} files waiting for the admin.`,
        );
      }
      if ((await this.countWaiting()) + this.sending.size > WAITING_MAX) {
        throw new ConflictException(
          "Too many files are waiting for the admin. Try again later.",
        );
      }
      return await this.receive(playerId, file);
    } finally {
      this.sending.delete(playerId);
    }
  }

  private async receive(
    playerId: string | null,
    file: Readable,
  ): Promise<string> {
    const id: string = newId();
    const { requirements, report, ...info }: ApworldInfo =
      await this.runner.uploadApworld(id, file);
    await this.database
      .insertInto("apworld")
      .values({
        ...info,
        id,
        playerId,
        requirements: JSON.stringify(requirements),
        report: JSON.stringify(report),
      })
      .execute();
    await this.audit.record(
      playerId === null ? "admin" : "player",
      "apworld.add",
      { id, name: toFileName(info.module) },
      info.version && `Version ${info.version}`,
    );
    return id;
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

  async report(id: string): Promise<ApworldReport> {
    const { report }: ApworldRow = await this.find(id);
    if (!report)
      throw new NotFoundException("There is no report of this file.");
    return report;
  }

  /** Players need the approved ones for their own Archipelago. */
  async open(
    { isAdmin }: Viewer,
    id: string,
  ): Promise<{ name: string; file: Response }> {
    const { module, state }: ApworldRow = await this.find(id);
    if (state === "refused") {
      throw new NotFoundException("This file no longer exists.");
    }
    if (state === "pending" && !isAdmin) {
      throw new ForbiddenException("This file wasn't approved yet.");
    }
    return {
      name: toFileName(module),
      file: await (state === "pending"
        ? this.runner.uploadedApworld(id)
        : this.runner.apworldFile(module)),
    };
  }

  /** Approving fails when the file doesn't work. Then it goes on waiting. */
  async decide(
    id: string,
    { isApproved, note }: ApworldDecision,
  ): Promise<void> {
    const { state, module, version }: ApworldRow = await this.find(id);
    if (state !== "pending") {
      throw new ConflictException("You already decided about this file.");
    }
    if (!isApproved) {
      await this.database
        .updateTable("apworld")
        .set({ state: "refused", note: note || null })
        .where("id", "=", id)
        .execute();
      await this.runner.removeUpload(id);
      await this.audit.record(
        "admin",
        "apworld.refuse",
        { id, name: toFileName(module) },
        note || null,
      );
      return;
    }
    const games: CatalogGame[] = await this.runner.approveApworld(id, module);
    await this.database.transaction().execute(async (transaction) => {
      // It took the place of an older version.
      await transaction
        .deleteFrom("apworld")
        .where("module", "=", module)
        .where("state", "=", "approved")
        .execute();
      await transaction
        .updateTable("apworld")
        .set({
          state: "approved",
          // What it really is, rather than what it said.
          game: games.map(({ name }: CatalogGame): string => name).join(", "),
          version: games[0]?.version ?? version,
        })
        .where("id", "=", id)
        .execute();
    });
    await this.audit.record(
      "admin",
      "apworld.approve",
      { id, name: toFileName(module) },
      version && `Version ${version}`,
    );
  }

  /** Players can take back their own, until one is approved. */
  async remove({ isAdmin, playerId }: Viewer, id: string): Promise<void> {
    const row: ApworldRow = await this.find(id);
    if (!isAdmin && (playerId === null || row.playerId !== playerId)) {
      throw new ForbiddenException("Someone else sent this file.");
    }
    if (!isAdmin && row.state === "approved") {
      throw new ForbiddenException(
        "Only the admin can remove it now, as games may use it.",
      );
    }
    if (row.state === "approved") await this.runner.removeApworld(row.module);
    else await this.runner.removeUpload(id);
    await this.database.deleteFrom("apworld").where("id", "=", id).execute();
    await this.audit.record(isAdmin ? "admin" : "player", "apworld.remove", {
      id,
      name: toFileName(row.module),
    });
  }
}
