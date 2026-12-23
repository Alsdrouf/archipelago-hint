import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Kysely, Transaction } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import type { Account, GameChoice, NewLobby } from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type { CheckedEntry, GameInfo, Generation } from "../runner/protocol.js";
import { RoomsService, type Room } from "./rooms.service.js";
import { RunnerClient } from "./runner-client.js";

const FOLLOW_MS = 1000;
const MAX_ENTRIES = 100;

/** Archipelago fills these in itself, so they can be the same. */
const isTemplate = (name: string): boolean => name.includes("{");

/** What happens in a room before it has a game. */
@Injectable()
export class LobbyService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Lobby");
  /** Who has settings being checked. One at a time, so nobody blocks others. */
  private readonly checking: Set<string> = new Set<string>();
  private isClosing = false;
  /** The latest try of each room. An older one no longer has a say. */
  private readonly following: Map<string, symbol> = new Map<string, symbol>();

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Goes on with what was being generated when the API stopped. */
  async onModuleInit(): Promise<void> {
    const rooms = await this.database
      .selectFrom("room")
      .select("id")
      .where("stage", "=", "generating")
      .execute();
    for (const { id } of rooms) this.follow(id);
  }

  onApplicationShutdown(): void {
    this.isClosing = true;
  }

  async listGames(): Promise<GameChoice[]> {
    return (await this.runner.games()).games.map(
      ({ name, isAvailable, module, missingRoms }): GameChoice => ({
        name,
        isAvailable,
        needsRom: !isAvailable && missingRoms.length > 0,
        isAdded: module !== null,
      }),
    );
  }

  create(
    account: Account,
    { name, gamesPerPlayer }: NewLobby,
  ): Promise<string> {
    return this.rooms.createLobby(account, name, gamesPerPlayer);
  }

  // The settings of the players

  private async check(
    account: Account,
    id: string,
    yaml: string,
  ): Promise<CheckedEntry[]> {
    if (this.checking.has(account.id)) {
      throw new ConflictException(
        "Your last settings are still being checked.",
      );
    }
    this.checking.add(account.id);
    try {
      return await this.runner.check(id, yaml);
    } finally {
      this.checking.delete(account.id);
    }
  }

  /** Locks the room, so that generating can't start in the middle. */
  private async lockLobby(
    transaction: Transaction<Database>,
    id: string,
  ): Promise<Room> {
    const room: Room | undefined = await transaction
      .selectFrom("room")
      .selectAll()
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirst();
    if (!room) throw new NotFoundException("This room doesn't exist.");
    if (room.stage !== "lobby") {
      throw new ConflictException("The game is already being made.");
    }
    return room;
  }

  private requireUniqueNames(names: string[]): void {
    const seen: Set<string> = new Set<string>();
    for (const name of names) {
      const key: string = name.toLowerCase();
      if (seen.has(key) && !isTemplate(name)) {
        throw new ConflictException(
          `There is already a player called ${name}. Choose another name.`,
        );
      }
      seen.add(key);
    }
  }

  async add(account: Account, id: string, yaml: string): Promise<void> {
    if ((await this.rooms.find(id)).stage !== "lobby") {
      throw new ConflictException("The game is already being made.");
    }
    const added: CheckedEntry[] = await this.check(account, id, yaml);
    await this.database.transaction().execute(async (transaction) => {
      const { gamesPerPlayer }: Room = await this.lockLobby(transaction, id);
      const entries = await transaction
        .selectFrom("roomEntry")
        .select(["name", "userId"])
        .where("roomId", "=", id)
        .execute();
      const own: number = entries.filter(
        ({ userId }): boolean => userId === account.id,
      ).length;
      if (own + added.length > gamesPerPlayer) {
        throw new ConflictException(
          gamesPerPlayer === 1
            ? "Everyone can add one game here."
            : `Everyone can add up to ${String(gamesPerPlayer)} games here.`,
        );
      }
      if (entries.length + added.length > MAX_ENTRIES) {
        throw new ConflictException("This room is full.");
      }
      this.requireUniqueNames([...entries, ...added].map(({ name }) => name));
      await transaction
        .insertInto("roomEntry")
        .values(
          added.map((entry: CheckedEntry) => ({
            ...entry,
            roomId: id,
            userId: account.id,
          })),
        )
        .execute();
    });
  }

  async replace(
    account: Account,
    id: string,
    entryId: number,
    yaml: string,
  ): Promise<void> {
    if ((await this.findEntry(id, entryId)).userId !== account.id) {
      throw new ForbiddenException("These are someone else's settings.");
    }
    const [entry, ...others]: CheckedEntry[] = await this.check(
      account,
      id,
      yaml,
    );
    if (!entry || others.length > 0) {
      throw new ConflictException("Keep to one game here, and add the others.");
    }
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      const rest = await transaction
        .selectFrom("roomEntry")
        .select("name")
        .where("roomId", "=", id)
        .where("id", "!=", entryId)
        .execute();
      this.requireUniqueNames([...rest, entry].map(({ name }) => name));
      await transaction
        .updateTable("roomEntry")
        .set({ ...entry, isReady: false })
        .where("id", "=", entryId)
        .execute();
    });
  }

  private async findEntry(
    id: string,
    entryId: number,
  ): Promise<{ userId: string; yaml: string }> {
    const entry = await this.database
      .selectFrom("roomEntry")
      .select(["userId", "yaml"])
      .where("roomId", "=", id)
      .where("id", "=", entryId)
      .executeTakeFirst();
    if (!entry) throw new NotFoundException("These settings no longer exist.");
    return entry;
  }

  private async findAllowedEntry(
    account: Account,
    id: string,
    entryId: number,
  ): Promise<{ yaml: string }> {
    const entry = await this.findEntry(id, entryId);
    if (
      entry.userId !== account.id &&
      !(await this.rooms.canManage(account, await this.rooms.find(id)))
    ) {
      throw new ForbiddenException("These are someone else's settings.");
    }
    return entry;
  }

  async read(account: Account, id: string, entryId: number): Promise<string> {
    return (await this.findAllowedEntry(account, id, entryId)).yaml;
  }

  async remove(account: Account, id: string, entryId: number): Promise<void> {
    await this.findAllowedEntry(account, id, entryId);
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      await transaction
        .deleteFrom("roomEntry")
        .where("id", "=", entryId)
        .execute();
    });
  }

  /** For all games of the account. */
  async setReady(
    account: Account,
    id: string,
    isReady: boolean,
  ): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      await transaction
        .updateTable("roomEntry")
        .set({ isReady })
        .where("roomId", "=", id)
        .where("userId", "=", account.id)
        .execute();
    });
  }

  // Making the game

  async generate(account: Account, id: string): Promise<void> {
    const room: Room = await this.rooms.findManaged(account, id);
    const players: string[] = await this.database
      .transaction()
      .execute(async (transaction): Promise<string[]> => {
        await this.lockLobby(transaction, id);
        const entries = await transaction
          .selectFrom("roomEntry")
          .select(["userId", "yaml", "isReady"])
          .where("roomId", "=", id)
          .orderBy("id")
          .execute();
        if (entries.length === 0) {
          throw new ConflictException("Nobody has added a game yet.");
        }
        if (entries.some(({ isReady }): boolean => !isReady)) {
          throw new ConflictException("Not everyone is ready yet.");
        }
        await transaction
          .updateTable("room")
          .set({
            stage: "generating",
            // Kept apart, as an account could be deleted in the meantime.
            generation: JSON.stringify({
              userIds: entries.map(({ userId }): string => userId),
              problem: null,
              log: null,
            }),
          })
          .where("id", "=", id)
          .execute();
        return entries.map(({ yaml }): string => yaml);
      });
    // What still waits for an earlier try must not see this one.
    this.following.delete(id);
    try {
      await this.runner.forgetGeneration(id);
      await this.runner.generate(id, this.rooms.address(room), players);
    } catch (error: unknown) {
      await this.reopen(id, "The game couldn't be made. Try again.", null);
      throw error;
    }
    this.follow(id);
    await this.audit.record(account, "room.generate", room.name);
  }

  async cancel(account: Account, id: string): Promise<void> {
    const { name }: Room = await this.rooms.findManaged(account, id);
    // First, so that nothing that still ends can open the room.
    await this.reopen(id, "Someone who manages the room stopped it.", null);
    await this.runner.forgetGeneration(id);
    await this.audit.record(account, "room.cancel", name);
  }

  private async reopen(
    id: string,
    problem: string,
    log: string | null,
  ): Promise<void> {
    await this.database
      .updateTable("room")
      .set({
        stage: "lobby",
        generation: JSON.stringify({ userIds: [], problem, log }),
      })
      .where("id", "=", id)
      .where("stage", "=", "generating")
      .execute();
  }

  private follow(id: string): void {
    const attempt: symbol = Symbol(id);
    this.following.set(id, attempt);
    this.waitForGame(id, attempt).catch((error: unknown): void =>
      this.logger.error(`Lost track of ${id}: ${String(error)}`),
    );
  }

  private async waitForGame(id: string, attempt: symbol): Promise<void> {
    while (!this.isClosing) {
      await new Promise<void>((resolve): void => {
        setTimeout(resolve, FOLLOW_MS).unref();
      });
      const status: Generation | "unknown" | "unreachable" =
        await this.askStatus(id);
      if (this.following.get(id) !== attempt) return;
      if (status === "unreachable") continue;
      if (status === "unknown") {
        // Also after someone stopped it, which this doesn't write over.
        await this.reopen(id, "Making the game was interrupted.", null);
        return;
      }
      if (status.state === "done") await this.finish(id, status.game);
      else if (status.state === "failed") {
        await this.reopen(id, status.problem, status.log);
      } else continue;
      await this.runner.forgetGeneration(id);
      return;
    }
  }

  private async askStatus(
    id: string,
  ): Promise<Generation | "unknown" | "unreachable"> {
    try {
      return await this.runner.generation(id);
    } catch (error: unknown) {
      return error instanceof HttpException && error.getStatus() === 404
        ? "unknown"
        : "unreachable";
    }
  }

  private async finish(id: string, game: GameInfo): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      const room = await transaction
        .updateTable("room")
        .set({
          stage: "game",
          enabled: true,
          game: JSON.stringify(game),
          lastActiveAt: new Date(),
        })
        .where("id", "=", id)
        .where("stage", "=", "generating")
        .returning("generation")
        .executeTakeFirst();
      const userIds: string[] = room?.generation?.userIds ?? [];
      if (userIds.length === 0) return;
      const known = await transaction
        .selectFrom("user")
        .select("id")
        .where("id", "in", userIds)
        .execute();
      // The slots are in the order of the entries.
      const players = userIds
        .map((userId: string, index: number) => ({
          roomId: id,
          slot: index + 1,
          userId,
        }))
        .filter(({ userId }): boolean =>
          known.some((user): boolean => user.id === userId),
        );
      if (players.length > 0) {
        await transaction.insertInto("roomPlayer").values(players).execute();
      }
    });
  }
}
