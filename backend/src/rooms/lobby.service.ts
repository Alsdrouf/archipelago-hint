import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Kysely, Selectable, Transaction } from "kysely";

import type { Viewer } from "../auth/viewer.js";
import { AddressLimit } from "../shared/address-limit.js";
import { AuditService } from "../audit/audit.service.js";
import type {
  AuditActor,
  EntryChange,
  GameChoice,
  SlotPasswordChange,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type { CheckedEntry, GameInfo, Generation } from "../runner/protocol.js";
import {
  requireSlotPasswords,
  RoomsService,
  type Room,
} from "./rooms.service.js";
import { hashSlotPassword } from "./slot-password.js";
import { RunnerClient } from "./runner-client.js";

const FOLLOW_MS = 1000;
export const MAX_ENTRIES = 100;
/** Each check starts a container, and needs no account. */
const MAX_CHECKS = 40;
const CHECKS_MS: number = 10 * 60 * 1000;

/** Archipelago fills these in itself, so they can be the same. */
const isTemplate = (name: string): boolean => name.includes("{");

const actorOf = ({ isAdmin }: Viewer): AuditActor =>
  isAdmin ? "admin" : "player";

type Entry = Pick<
  Selectable<Database["roomEntry"]>,
  "playerId" | "name" | "game" | "yaml" | "passwordHash"
>;

/** What happens in a room before it has a game. */
@Injectable()
export class LobbyService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Lobby");
  /** Who has settings being checked. One at a time, so nobody blocks others. */
  private readonly checking: Set<string> = new Set<string>();
  private readonly checks: AddressLimit = new AddressLimit(
    MAX_CHECKS,
    CHECKS_MS,
  );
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

  // The settings of the players

  private async check(
    { isAdmin, address }: Viewer,
    playerId: string | null,
    id: string,
    yaml: string,
  ): Promise<CheckedEntry[]> {
    if (!isAdmin && this.checks.isReached(address)) {
      throw new HttpException(
        "Too many settings came from here. Try again in ten minutes.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const key: string = playerId ?? "admin";
    if (this.checking.has(key)) {
      throw new ConflictException(
        "Your last settings are still being checked.",
      );
    }
    this.checks.count(address);
    this.checking.add(key);
    try {
      return await this.runner.check(id, yaml);
    } finally {
      this.checking.delete(key);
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

  async add(
    viewer: Viewer,
    playerId: string,
    id: string,
    { yaml, password }: EntryChange,
  ): Promise<void> {
    const room: Room = await this.rooms.find(id);
    if (room.stage !== "lobby") {
      throw new ConflictException("The game is already being made.");
    }
    const passwordHash: string | null =
      (await this.hashPassword(viewer, room, password)) ?? null;
    const checked: CheckedEntry[] = await this.check(
      viewer,
      playerId,
      id,
      yaml,
    );
    const added = await this.database
      .transaction()
      .execute(async (transaction) => {
        const { gamesPerPlayer }: Room = await this.lockLobby(transaction, id);
        const entries = await transaction
          .selectFrom("roomEntry")
          .select(["name", "playerId"])
          .where("roomId", "=", id)
          .execute();
        const own: number = entries.filter(
          (entry): boolean => entry.playerId === playerId,
        ).length;
        // The admin can also add the games of others.
        if (!viewer.isAdmin && own + checked.length > gamesPerPlayer) {
          throw new ConflictException(
            gamesPerPlayer === 1
              ? "Everyone can add one game here."
              : `Everyone can add up to ${String(gamesPerPlayer)} games here.`,
          );
        }
        if (entries.length + checked.length > MAX_ENTRIES) {
          throw new ConflictException("This room is full.");
        }
        this.requireUniqueNames(
          [...entries, ...checked].map(({ name }) => name),
        );
        return transaction
          .insertInto("roomEntry")
          .values(
            checked.map((entry: CheckedEntry) => ({
              ...entry,
              roomId: id,
              playerId,
              passwordHash,
              isForced: viewer.isAdmin && passwordHash !== null,
            })),
          )
          .returning(["id", "name", "game"])
          .execute();
      });
    for (const { id: entryId, name, game } of added) {
      await this.audit.record(
        actorOf(viewer),
        "player.add",
        { id: String(entryId), name, roomId: id },
        game,
      );
      if (passwordHash !== null) {
        await this.recordPassword(viewer, id, { name, game }, true);
      }
    }
  }

  /** Undefined when it stays as it is. */
  private async hashPassword(
    viewer: Viewer,
    { settings }: Room,
    password: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (password === undefined) return undefined;
    // Also to remove one, as it can be from the admin.
    requireSlotPasswords(viewer, settings);
    return password === null ? null : hashSlotPassword(password);
  }

  private async recordPassword(
    viewer: Viewer,
    roomId: string,
    { name, game }: Pick<CheckedEntry, "name" | "game">,
    isSet: boolean,
  ): Promise<void> {
    await this.audit.record(
      actorOf(viewer),
      isSet ? "player.lock" : "player.unlock",
      { id: null, name, roomId },
      game,
    );
  }

  async replace(
    viewer: Viewer,
    id: string,
    entryId: number,
    { yaml, password }: EntryChange,
  ): Promise<void> {
    const { name: oldName, passwordHash: oldHash } = await this.findOwnEntry(
      viewer,
      id,
      entryId,
    );
    const passwordHash: string | null | undefined = await this.hashPassword(
      viewer,
      await this.rooms.find(id),
      password,
    );
    const [entry, ...others]: CheckedEntry[] = await this.check(
      viewer,
      viewer.playerId,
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
        .set({
          ...entry,
          isReady: false,
          ...(passwordHash !== undefined && {
            passwordHash,
            isForced: viewer.isAdmin && passwordHash !== null,
          }),
        })
        .where("id", "=", entryId)
        .execute();
    });
    await this.audit.record(
      actorOf(viewer),
      "player.change",
      { id: String(entryId), name: entry.name, roomId: id },
      entry.name === oldName ? entry.game : `Was ${oldName}`,
    );
    if (passwordHash || (passwordHash === null && oldHash !== null)) {
      await this.recordPassword(viewer, id, entry, passwordHash !== null);
    }
  }

  /** The settings stay as they are, and ready. */
  async setPassword(
    viewer: Viewer,
    id: string,
    entryId: number,
    { password, current }: SlotPasswordChange,
  ): Promise<void> {
    const room: Room = await this.rooms.find(id);
    requireSlotPasswords(viewer, room.settings);
    const entry = await this.findEntry(id, entryId);
    if (!viewer.isAdmin && entry.playerId !== viewer.playerId) {
      await this.rooms.requireCurrentPassword(
        viewer,
        entry.passwordHash,
        current,
      );
    }
    const passwordHash: string | null =
      (await this.hashPassword(viewer, room, password)) ?? null;
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      await transaction
        .updateTable("roomEntry")
        .set({
          passwordHash,
          isForced: viewer.isAdmin && passwordHash !== null,
        })
        .where("id", "=", entryId)
        .execute();
    });
    await this.recordPassword(viewer, id, entry, passwordHash !== null);
  }

  private async findEntry(id: string, entryId: number): Promise<Entry> {
    await this.rooms.find(id);
    const entry: Entry | undefined = await this.database
      .selectFrom("roomEntry")
      .select(["playerId", "name", "game", "yaml", "passwordHash"])
      .where("roomId", "=", id)
      .where("id", "=", entryId)
      .executeTakeFirst();
    if (!entry) throw new NotFoundException("These settings no longer exist.");
    return entry;
  }

  /** Everyone has their own ones, and the admin all of them. */
  private async findOwnEntry(
    { isAdmin, playerId }: Viewer,
    id: string,
    entryId: number,
  ): Promise<Entry> {
    const entry: Entry = await this.findEntry(id, entryId);
    if (!isAdmin && entry.playerId !== playerId) {
      throw new ForbiddenException("These are someone else's settings.");
    }
    return entry;
  }

  /** Of any room, for the admin. */
  async describe(
    entryId: number,
    roomId?: string,
  ): Promise<{ name: string; game: string; yaml: string; roomName: string }> {
    const entry = await this.database
      .selectFrom("roomEntry")
      .innerJoin("room", "room.id", "roomEntry.roomId")
      .select([
        "roomEntry.name",
        "roomEntry.game",
        "roomEntry.yaml",
        "room.name as roomName",
      ])
      .where("roomEntry.id", "=", entryId)
      .$if(roomId !== undefined, (query) =>
        query.where("room.id", "=", roomId ?? ""),
      )
      .executeTakeFirst();
    if (!entry) throw new NotFoundException("These settings no longer exist.");
    return entry;
  }

  async read(viewer: Viewer, id: string, entryId: number): Promise<string> {
    // Also those of a room that was kept.
    if (viewer.isAdmin) return (await this.describe(entryId, id)).yaml;
    return (await this.findOwnEntry(viewer, id, entryId)).yaml;
  }

  async remove(viewer: Viewer, id: string, entryId: number): Promise<void> {
    const { name, game } = await this.findOwnEntry(viewer, id, entryId);
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      await transaction
        .deleteFrom("roomEntry")
        .where("id", "=", entryId)
        .execute();
    });
    await this.audit.record(
      actorOf(viewer),
      "player.remove",
      { id: String(entryId), name, roomId: id },
      game,
    );
  }

  async setReady(
    viewer: Viewer,
    id: string,
    entryId: number,
    isReady: boolean,
  ): Promise<void> {
    await this.findOwnEntry(viewer, id, entryId);
    await this.database.transaction().execute(async (transaction) => {
      await this.lockLobby(transaction, id);
      await transaction
        .updateTable("roomEntry")
        .set({ isReady })
        .where("id", "=", entryId)
        .execute();
    });
  }

  // Making the game

  /** Everyone has to be ready, but for those that the admin chose not to wait for. */
  async generate(id: string, notReady: readonly number[]): Promise<void> {
    const room: Room = await this.rooms.find(id);
    const entries = await this.database
      .transaction()
      .execute(async (transaction) => {
        await this.lockLobby(transaction, id);
        const all = await transaction
          .selectFrom("roomEntry")
          .select(["id", "name", "playerId", "yaml", "isReady"])
          .where("roomId", "=", id)
          .orderBy("id")
          .execute();
        if (all.length === 0) {
          throw new ConflictException("Nobody has added a game yet.");
        }
        const waiting: string[] = all
          .filter((entry) => !entry.isReady && !notReady.includes(entry.id))
          .map(({ name }): string => name);
        if (waiting.length > 0) {
          throw new ConflictException(
            `Not everyone is ready yet: ${waiting.join(", ")}.`,
          );
        }
        await transaction
          .updateTable("room")
          .set({
            stage: "generating",
            generation: JSON.stringify({
              playerIds: all.map(({ playerId }): string => playerId),
              problem: null,
              log: null,
            }),
          })
          .where("id", "=", id)
          .execute();
        return all;
      });
    // What still waits for an earlier try must not see this one.
    this.following.delete(id);
    try {
      await this.runner.forgetGeneration(id);
      await this.runner.generate(
        id,
        this.rooms.address(),
        entries.map(({ yaml }): string => yaml),
      );
    } catch (error: unknown) {
      await this.reopen(id, "The game couldn't be made. Try again.", null);
      throw error;
    }
    this.follow(id);
    const early: string[] = entries
      .filter(({ isReady }): boolean => !isReady)
      .map(({ name }): string => name);
    await this.audit.record(
      "admin",
      "room.generate",
      { id, name: room.name },
      early.length > 0 ? `Without waiting for ${early.join(", ")}` : undefined,
    );
  }

  async cancel(id: string): Promise<void> {
    const { name }: Room = await this.rooms.find(id);
    // First, so that nothing that still ends can open the room.
    await this.reopen(id, "The admin stopped it.", null);
    await this.runner.forgetGeneration(id);
    await this.audit.record("admin", "room.cancel", { id, name });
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
        generation: JSON.stringify({ playerIds: [], problem, log }),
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
        await this.recordFailure(id, status.problem);
      } else continue;
      await this.runner.forgetGeneration(id);
      return;
    }
  }

  private async recordFailure(id: string, problem: string): Promise<void> {
    const room = await this.database
      .selectFrom("room")
      .select("name")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!room) return;
    await this.audit.record(
      "website",
      "room.generate-failed",
      { id, name: room.name },
      problem,
    );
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
      const playerIds: string[] = room?.generation?.playerIds ?? [];
      if (playerIds.length === 0) return;
      await transaction
        .insertInto("roomPlayer")
        .values(
          // The slots are in the order of the entries.
          playerIds.map((playerId: string, index: number) => ({
            roomId: id,
            slot: index + 1,
            playerId,
          })),
        )
        .execute();
      const entries = await transaction
        .selectFrom("roomEntry")
        .select(["passwordHash", "isForced"])
        .where("roomId", "=", id)
        .orderBy("id")
        .execute();
      const passwords = entries.flatMap(
        ({ passwordHash: hash, isForced }, index) =>
          hash === null
            ? []
            : [{ roomId: id, slot: index + 1, hash, isForced }],
      );
      if (passwords.length > 0) {
        await transaction
          .insertInto("slotPassword")
          .values(passwords)
          .execute();
      }
    });
  }
}
