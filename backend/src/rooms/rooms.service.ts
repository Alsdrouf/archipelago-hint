import { createHmac, timingSafeEqual } from "node:crypto";
import type { Readable } from "node:stream";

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
import { sql, type Kysely, type Transaction, type Selectable } from "kysely";

import { AddressLimit } from "../shared/address-limit.js";
import { AuditService } from "../audit/audit.service.js";
import type { Viewer } from "../auth/viewer.js";
import { CONFIG, type Config } from "../config.js";
import type {
  CurrentRoomResponse,
  NewLobby,
  PreviousRoom,
  RoomChange,
  RoomDetails,
  LobbyEntry,
  RoomFile,
  RoomLobby,
  RoomPlayer,
  RoomProgressResponse,
  RoomSettings,
  RoomState,
  RoomStateChange,
  RoomSummary,
  SlotPasswordChange,
  SlotPasswordResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type {
  GameInfo,
  RoomContainer,
  RoomTarget,
} from "../runner/protocol.js";
import { newId } from "../shared/id.js";
import { RoomCommands } from "./room-commands.service.js";
import { hashSlotPassword, isSlotPassword } from "./slot-password.js";
import { RunnerClient } from "./runner-client.js";

const SLEEP_CHECK_MS = 60_000;
/** Any number, as long as nothing else in this database uses it. */
const CURRENT_LOCK = 28_000;

export type Room = Selectable<Database["room"]>;

const NO_GAME: GameInfo = {
  seed: "",
  version: "",
  players: [],
  files: [],
  settings: {
    password: "",
    hintCost: 10,
    releaseMode: "auto",
    collectMode: "auto",
    remainingMode: "goal",
    freeHintMinutes: 0,
    stuckHintMinutes: 0,
    slotPasswords: false,
  },
};

function isSame(one: string, other: string): boolean {
  const a: Buffer = Buffer.from(one);
  const b: Buffer = Buffer.from(other);
  return a.length === b.length && timingSafeEqual(a, b);
}

const MAX_GUESSES = 10;
const GUESSES_MS: number = 15 * 60 * 1000;

function toFiles(
  game: GameInfo,
  isWanted: (file: GameInfo["files"][number]) => boolean,
): RoomFile[] {
  return game.files
    .filter(isWanted)
    .map(({ name, size }): RoomFile => ({ name, size }));
}

/** The admin can always set one. */
export function requireSlotPasswords(
  { isAdmin }: Viewer,
  { slotPasswords }: RoomSettings,
): void {
  if (!isAdmin && !slotPasswords) {
    throw new ConflictException(
      "The admin didn't turn on passwords for players in this room.",
    );
  }
}

@Injectable()
export class RoomsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Rooms");
  /** Of the passwords of slots and of the room. */
  private readonly guesses: AddressLimit = new AddressLimit(
    MAX_GUESSES,
    GUESSES_MS,
  );
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RoomCommands) private readonly commands: RoomCommands,
  ) {}

  onModuleInit(): void {
    if (this.config.rooms.sleepAfterMinutes === 0) return;
    this.timer = setInterval(
      (): void =>
        void this.sleepUnused().catch((error: unknown): void =>
          this.logger.warn(`Couldn't put rooms to sleep: ${String(error)}`),
        ),
      SLEEP_CHECK_MS,
    );
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  // Finding

  private async findAny(id: string): Promise<Room> {
    const room: Room | undefined = await this.database
      .selectFrom("room")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!room) throw new NotFoundException("This room doesn't exist.");
    return room;
  }

  private findCurrent(): Promise<Room | undefined> {
    return this.database
      .selectFrom("room")
      .selectAll()
      .where("isCurrent", "=", true)
      .executeTakeFirst();
  }

  /** The rooms that are kept for later can't be used until they are opened. */
  async find(id: string): Promise<Room> {
    const room: Room | undefined = await this.findCurrent();
    if (room?.id !== id) {
      throw new NotFoundException("This room isn't open anymore.");
    }
    return room;
  }

  /** For what only makes sense once there is a game. */
  async findGame(id: string): Promise<Room> {
    const room: Room = await this.find(id);
    if (room.stage !== "game") {
      throw new ConflictException("This room has no game yet.");
    }
    return room;
  }

  // Showing

  /** Of any room, for the admin. */
  async summary(id: string): Promise<RoomSummary> {
    const [room]: RoomSummary[] = await this.list(id);
    if (!room) throw new NotFoundException("This room doesn't exist.");
    return room;
  }

  /** Only the given one, or all of them. */
  async list(id?: string): Promise<RoomSummary[]> {
    const [rooms, entries, containers] = await Promise.all([
      this.database
        .selectFrom("room")
        .selectAll()
        .$if(id !== undefined, (query) => query.where("id", "=", id ?? ""))
        .orderBy("isCurrent", "desc")
        .orderBy("lastActiveAt", "desc")
        .execute(),
      this.database
        .selectFrom("roomEntry")
        .select(["roomId", "name", "game"])
        .orderBy("id")
        .execute(),
      this.runner.list(),
    ]);
    return rooms.map((room): RoomSummary => ({
      id: room.id,
      name: room.name,
      state: this.state(
        room,
        containers.find(({ roomId }): boolean => roomId === room.id),
      ),
      isCurrent: room.isCurrent,
      players:
        room.stage === "game"
          ? room.game.players.map(({ slot, name, game }) => ({
              slot,
              name,
              game,
            }))
          : entries
              .filter(({ roomId }): boolean => roomId === room.id)
              .map(({ name, game }, index) => ({
                slot: index + 1,
                name,
                game,
              })),
      createdAt: room.createdAt.toISOString(),
      startedAt: room.isStartKnown
        ? (room.startedAt?.toISOString() ?? null)
        : "unknown",
      lastActiveAt: room.lastActiveAt.toISOString(),
    }));
  }

  private state(room: Room, container: RoomContainer | undefined): RoomState {
    if (room.stage !== "game") return room.stage;
    if (container?.state === "running") return "running";
    if (!room.enabled) return "stopped";
    return container?.state === "crashed" ? "crashed" : "sleeping";
  }

  /** What everyone sees, once they entered the password if there is one. */
  async current(viewer: Viewer): Promise<CurrentRoomResponse> {
    const room: Room | undefined = await this.findCurrent();
    if (!room) return { room: null, isLocked: false };
    return this.isLockedFor(room, viewer)
      ? { room: null, isLocked: true }
      : { room: await this.describe(room, viewer), isLocked: false };
  }

  /** Whether this visitor still has to enter the password of the current room. */
  async isLocked(viewer: Viewer): Promise<boolean> {
    const room: Room | undefined = await this.findCurrent();
    return room !== undefined && this.isLockedFor(room, viewer);
  }

  private isLockedFor(
    { settings: { password } }: Room,
    { isAdmin, roomKey }: Viewer,
  ): boolean {
    if (isAdmin || password === "") return false;
    return roomKey === null || !isSame(roomKey, this.roomKey(password));
  }

  /**
   * What browsers keep instead of the password. It depends on nothing else, so it
   * goes on working after "Back to the lobby", and stops with another password.
   */
  private roomKey(password: string): string {
    return createHmac("sha256", this.config.authSecret)
      .update(`room password:${password}`)
      .digest("base64url");
  }

  /** Returns what the browser has to keep. Null when there is no password. */
  async unlock({ address }: Viewer, password: string): Promise<string | null> {
    const room: Room | undefined = await this.findCurrent();
    if (!room) throw new NotFoundException("There is no room right now.");
    if (room.settings.password === "") return null;
    this.requireGuess(address);
    const key: string = this.roomKey(password);
    if (!isSame(key, this.roomKey(room.settings.password))) {
      this.guesses.count(address);
      throw new ForbiddenException("This password is wrong.");
    }
    return key;
  }

  private requireGuess(address: string): void {
    if (this.guesses.isReached(address)) {
      throw new HttpException(
        "Too many tries. Wait some minutes.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Of any room, for the admin. */
  async details(id: string, viewer: Viewer): Promise<RoomDetails> {
    return this.describe(await this.findAny(id), viewer);
  }

  /** How far the players are, of any room, for the admin. */
  async progress(id: string): Promise<RoomProgressResponse> {
    const { stage }: Room = await this.findAny(id);
    if (stage !== "game") {
      throw new ConflictException("This room has no game yet.");
    }
    return this.runner.progress(id);
  }

  /** Those that count now. */
  private findSlotPasswords(
    id: string,
    { slotPasswords }: RoomSettings,
  ): Promise<{ slot: number; hash: string }[]> {
    return this.database
      .selectFrom("slotPassword")
      .select(["slot", "hash"])
      .where("roomId", "=", id)
      .$if(!slotPasswords, (query) => query.where("isForced", "=", true))
      .execute();
  }

  private async describe(room: Room, viewer: Viewer): Promise<RoomDetails> {
    const { id, game } = room;
    const [containers, players, entries, passwords] = await Promise.all([
      this.runner.list(),
      this.database
        .selectFrom("roomPlayer")
        .select(["slot", "playerId"])
        .where("roomId", "=", id)
        .execute(),
      // They can't change anymore, and the slots are in their order.
      this.database
        .selectFrom("roomEntry")
        .select(["id", "playerId"])
        .where("roomId", "=", id)
        .orderBy("id")
        .execute(),
      this.findSlotPasswords(id, room.settings),
    ]);
    const { slotPasswords } = room.settings;
    const settingsOf = (slot: number): number | null => {
      const entry = entries[slot - 1];
      return entry && (viewer.isAdmin || entry.playerId === viewer.playerId)
        ? entry.id
        : null;
    };
    return {
      id,
      name: room.name,
      state: this.state(
        room,
        containers.find(({ roomId }): boolean => roomId === id),
      ),
      hasPassword: room.settings.password !== "",
      slotPasswords,
      lobby: await this.lobby(room, viewer),
      version: game.version,
      players: game.players.map((player): RoomPlayer => ({
        ...player,
        goal: player.goal ?? null,
        files: toFiles(
          game,
          ({ slot, isSpoiler }): boolean => slot === player.slot && !isSpoiler,
        ),
        isOwn: players.some(
          ({ slot, playerId }): boolean =>
            slot === player.slot && playerId === viewer.playerId,
        ),
        settingsId: settingsOf(player.slot),
        hasPassword: passwords.some(
          ({ slot }): boolean => slot === player.slot,
        ),
      })),
      management: viewer.isAdmin
        ? {
            settings: room.settings,
            otherFiles: toFiles(
              game,
              ({ slot, isSpoiler }): boolean => slot === null || isSpoiler,
            ),
          }
        : null,
    };
  }

  private async lobby(
    room: Room,
    { isAdmin, playerId: ownId }: Viewer,
  ): Promise<RoomLobby | null> {
    if (room.stage === "game") return null;
    const entries = await this.database
      .selectFrom("roomEntry")
      .select([
        "id",
        "name",
        "game",
        "isReady",
        "playerId",
        "passwordHash",
        "isForced",
      ])
      .where("roomId", "=", room.id)
      .orderBy("id")
      .execute();
    return {
      gamesPerPlayer: room.gamesPerPlayer,
      entries: entries.map(
        ({ playerId, passwordHash, isForced, ...entry }): LobbyEntry => ({
          ...entry,
          isOwn: playerId === ownId,
          hasPassword:
            passwordHash !== null && (isForced || room.settings.slotPasswords),
        }),
      ),
      problem: room.generation?.problem ?? null,
      log: isAdmin ? (room.generation?.log ?? null) : null,
    };
  }

  // Making, switching and deleting

  /** Where games connect. */
  address(): string {
    const { domain, port } = this.config.rooms.address;
    return `${domain}:${String(port)}`;
  }

  async createLobby({
    name,
    gamesPerPlayer,
    slotPasswords,
    previous,
  }: NewLobby): Promise<string> {
    const id: string = newId();
    await this.replaceCurrent(previous, (transaction) =>
      transaction
        .insertInto("room")
        .values({
          id,
          name,
          isCurrent: true,
          enabled: false,
          stage: "lobby",
          gamesPerPlayer,
          game: JSON.stringify(NO_GAME),
          settings: JSON.stringify({ ...NO_GAME.settings, slotPasswords }),
        })
        .execute(),
    );
    await this.audit.record("admin", "room.create", { id, name });
    return id;
  }

  /**
   * Another lobby with the same players and settings takes the place of a game, so
   * that some can change theirs. Nothing of the old game is left in it.
   */
  async reopenLobby(id: string, previous: PreviousRoom): Promise<string> {
    const { name, gamesPerPlayer, settings }: Room = await this.findGame(id);
    const newRoomId: string = newId();
    await this.replaceCurrent(previous, async (transaction, replaced) => {
      if (replaced?.id !== id) {
        throw new ConflictException("Another room was opened in the meantime.");
      }
      const entries = await transaction
        .selectFrom("roomEntry")
        .select(["playerId", "name", "game", "yaml", "isReady"])
        .where("roomId", "=", id)
        .orderBy("id")
        .execute();
      if (entries.length === 0) {
        throw new ConflictException(
          "This game was made elsewhere, so the settings of its players aren't here.",
        );
      }
      // Not those of the entries, as they can have changed since.
      const passwords = await transaction
        .selectFrom("slotPassword")
        .select(["slot", "hash", "isForced"])
        .where("roomId", "=", id)
        .execute();
      // The slots are in the order of the entries.
      const passwordOf = (
        index: number,
      ): { hash: string; isForced: boolean } | undefined =>
        passwords.find(({ slot }): boolean => slot === index + 1);
      await transaction
        .insertInto("room")
        .values({
          id: newRoomId,
          name,
          isCurrent: true,
          enabled: false,
          stage: "lobby",
          gamesPerPlayer,
          game: JSON.stringify(NO_GAME),
          settings: JSON.stringify(settings),
        })
        .execute();
      await transaction
        .insertInto("roomEntry")
        .values(
          entries.map((entry, index) => ({
            ...entry,
            roomId: newRoomId,
            passwordHash: passwordOf(index)?.hash ?? null,
            isForced: passwordOf(index)?.isForced ?? false,
          })),
        )
        .execute();
    });
    await this.audit.record(
      "admin",
      "room.reopen",
      { id: newRoomId, name },
      previous === "keep" ? "Kept the previous game" : null,
    );
    return newRoomId;
  }

  async create(
    name: string,
    game: Readable,
    slotPasswords: boolean,
    previous: PreviousRoom,
  ): Promise<string> {
    const id: string = newId();
    // First, so that a file that doesn't work leaves everything as it is.
    const info: GameInfo = await this.runner.create(id, this.address(), game);
    try {
      await this.replaceCurrent(previous, (transaction) =>
        transaction
          .insertInto("room")
          .values({
            id,
            name,
            isCurrent: true,
            enabled: true,
            game: JSON.stringify(info),
            settings: JSON.stringify({ ...info.settings, slotPasswords }),
          })
          .execute(),
      );
    } catch (error: unknown) {
      await this.runner.remove(id);
      throw error;
    }
    await this.audit.record("admin", "room.import", { id, name });
    return id;
  }

  /** Goes on with a room that was kept. The current one is kept instead. */
  async open(id: string): Promise<void> {
    const { name, isCurrent }: Room = await this.findAny(id);
    if (isCurrent) return;
    await this.replaceCurrent("keep", (transaction) =>
      transaction
        .updateTable("room")
        .set({ isCurrent: true, lastActiveAt: new Date() })
        .where("id", "=", id)
        .execute(),
    );
    await this.audit.record("admin", "room.open", { id, name });
  }

  /** Makes place for another current room, which the action adds or changes. */
  private async replaceCurrent(
    previous: PreviousRoom,
    action: (
      transaction: Transaction<Database>,
      replaced: Room | undefined,
    ) => Promise<unknown>,
  ): Promise<void> {
    const old: Room | undefined = await this.database
      .transaction()
      .execute(async (transaction): Promise<Room | undefined> => {
        // One at a time, as only one room can be the current one.
        await sql`select pg_advisory_xact_lock(${CURRENT_LOCK})`.execute(
          transaction,
        );
        const replaced: Room | undefined = await transaction
          .updateTable("room")
          .set({ isCurrent: false })
          .where("isCurrent", "=", true)
          .returningAll()
          .executeTakeFirst();
        if (replaced?.stage === "generating") {
          await transaction
            .updateTable("room")
            .set({ stage: "lobby", generation: null })
            .where("id", "=", replaced.id)
            .execute();
        }
        await action(transaction, replaced);
        return replaced;
      });
    if (!old) return;
    if (old.stage === "generating") await this.runner.forgetGeneration(old.id);
    if (previous === "delete") await this.remove(old.id);
    else if (old.stage === "game") await this.stopServer(old.id);
  }

  async remove(id: string): Promise<void> {
    const { name }: Room = await this.findAny(id);
    await this.runner.remove(id);
    await this.database.deleteFrom("room").where("id", "=", id).execute();
    await this.audit.record("admin", "room.delete", { id, name });
  }

  // Managing

  async change(
    id: string,
    { name, gamesPerPlayer, settings }: RoomChange,
  ): Promise<void> {
    const room: Room = await this.find(id);
    const isEmpty: boolean =
      name === undefined && gamesPerPlayer === undefined && !settings;
    if (isEmpty) return;
    await this.database
      .updateTable("room")
      .set({
        ...(gamesPerPlayer !== undefined && { gamesPerPlayer }),
        ...(name !== undefined && { name }),
        ...(settings && { settings: JSON.stringify(settings) }),
      })
      .where("id", "=", id)
      .execute();
    if (settings) await this.restartIfRunning(id);
    // Not the settings themselves, as the room's password is one of them.
    const changes: (string | false)[] = [
      name !== undefined && name !== room.name && `Was ${room.name}`,
      gamesPerPlayer !== undefined &&
        gamesPerPlayer !== room.gamesPerPlayer &&
        `Games per player: ${String(gamesPerPlayer)}`,
      settings !== undefined && "Server settings",
    ];
    await this.audit.record(
      "admin",
      "room.change",
      { id, name: name ?? room.name },
      changes.filter(Boolean).join(", ") || null,
    );
  }

  async changeState(id: string, { action }: RoomStateChange): Promise<void> {
    const room: Room = await this.findGame(id);
    await this.database
      .updateTable("room")
      .set({ enabled: action !== "stop", lastActiveAt: new Date() })
      .where("id", "=", id)
      .execute();
    if (action !== "start") await this.stopServer(id);
    if (action !== "stop") await this.startServer(room, false);
    await this.audit.record("admin", `room.${action}`, { id, name: room.name });
  }

  async restore(id: string, backup: string): Promise<void> {
    const { name }: Room = await this.findGame(id);
    const wasRunning: boolean = await this.isRunning(id);
    await this.runner.restore(id, backup);
    if (wasRunning) await this.start(id);
    await this.audit.record("admin", "room.restore", { id, name }, backup);
  }

  private async isRunning(id: string): Promise<boolean> {
    return (await this.runner.list()).some(
      ({ roomId, state }: RoomContainer): boolean =>
        roomId === id && state === "running",
    );
  }

  private async restartIfRunning(id: string): Promise<void> {
    if (!(await this.isRunning(id))) return;
    await this.stopServer(id);
    await this.start(id);
  }

  private async start(id: string): Promise<void> {
    await this.startServer(await this.find(id), false);
  }

  private async stopServer(id: string): Promise<void> {
    await this.commands.collect(id);
    await this.runner.stop(id);
  }

  private async startServer(
    { id, settings }: Pick<Room, "id" | "settings">,
    isWaking: boolean,
  ): Promise<RoomTarget> {
    const passwords = await this.findSlotPasswords(id, settings);
    const target: RoomTarget = await this.runner.start(
      id,
      settings,
      Object.fromEntries(
        passwords.map(({ slot, hash }): [string, string] => [
          String(slot),
          hash,
        ]),
      ),
      isWaking,
    );
    await this.database
      .updateTable("room")
      .set({ startedAt: new Date() })
      .where("id", "=", id)
      .where("startedAt", "is", null)
      .where("isStartKnown", "=", true)
      .execute();
    return target;
  }

  // Playing

  /** Another browser than the player's has to know the password. */
  async requireCurrentPassword(
    { address }: Viewer,
    hash: string | null,
    current: string | undefined,
  ): Promise<void> {
    if (hash === null || current === undefined) {
      throw new ForbiddenException("This is someone else's game.");
    }
    this.requireGuess(address);
    // Before it is checked, so that many at once count too.
    this.guesses.count(address);
    if (!(await isSlotPassword(current, hash))) {
      throw new ForbiddenException("The current password is wrong.");
    }
  }

  async setSlotPassword(
    viewer: Viewer,
    id: string,
    slot: number,
    { password, current }: SlotPasswordChange,
  ): Promise<SlotPasswordResponse> {
    const { isAdmin, playerId }: Viewer = viewer;
    const { game, settings }: Room = await this.findGame(id);
    const player = game.players.find((one): boolean => one.slot === slot);
    if (!player) throw new NotFoundException("This player doesn't exist.");
    requireSlotPasswords(viewer, settings);
    const owner = await this.database
      .selectFrom("roomPlayer")
      .select("playerId")
      .where("roomId", "=", id)
      .where("slot", "=", slot)
      .executeTakeFirst();
    if (!isAdmin && (!owner || owner.playerId !== playerId)) {
      const kept = (await this.findSlotPasswords(id, settings)).find(
        (one): boolean => one.slot === slot,
      );
      await this.requireCurrentPassword(viewer, kept?.hash ?? null, current);
    }
    const hash: string | null =
      password === null ? null : await hashSlotPassword(password);
    if (hash === null) {
      await this.database
        .deleteFrom("slotPassword")
        .where("roomId", "=", id)
        .where("slot", "=", slot)
        .execute();
    } else {
      await this.database
        .insertInto("slotPassword")
        .values({ roomId: id, slot, hash, isForced: isAdmin })
        .onConflict((conflict) =>
          conflict
            .columns(["roomId", "slot"])
            .doUpdateSet({ hash, isForced: isAdmin }),
        )
        .execute();
    }
    const response: SlotPasswordResponse = await this.runner.setSlotPassword(
      id,
      slot,
      hash,
    );
    await this.audit.record(
      isAdmin ? "admin" : "player",
      hash === null ? "player.unlock" : "player.lock",
      { id: null, name: player.name, roomId: id },
      player.game,
    );
    return response;
  }

  /** Players only get the files that they play with, of the current room. */
  async openFile(
    { isAdmin }: Viewer,
    id: string,
    name: string,
  ): Promise<Response> {
    const { game }: Room = await (isAdmin ? this.findAny(id) : this.find(id));
    const file = game.files.find((one): boolean => one.name === name);
    if (!file || ((file.isSpoiler || file.slot === null) && !isAdmin)) {
      throw new NotFoundException("This file doesn't exist.");
    }
    return this.runner.file(id, name);
  }

  // For the gateway

  /** Someone connects. Null when there is no room, or the admin stopped it. */
  async wake(): Promise<RoomTarget | null> {
    const room = await this.database
      .updateTable("room")
      .set({ lastActiveAt: new Date() })
      .where("isCurrent", "=", true)
      .where("enabled", "=", true)
      .returning(["id", "settings"])
      .executeTakeFirst();
    return room ? this.startServer(room, true) : null;
  }

  async markActive(): Promise<void> {
    await this.database
      .updateTable("room")
      .set({ lastActiveAt: new Date() })
      .where("isCurrent", "=", true)
      .execute();
  }

  private async sleepUnused(): Promise<void> {
    const running: string[] = (await this.runner.list())
      .filter(({ state }: RoomContainer): boolean => state === "running")
      .map(({ roomId }: RoomContainer): string => roomId);
    if (running.length === 0) return;
    const before: Date = new Date(
      Date.now() - this.config.rooms.sleepAfterMinutes * 60_000,
    );
    const unused = await this.database
      .selectFrom("room")
      .select("id")
      .where("id", "in", running)
      .where((expression) =>
        expression.or([
          expression("lastActiveAt", "<", before),
          expression("isCurrent", "=", false),
        ]),
      )
      .execute();
    for (const { id } of unused) {
      await this.stopServer(id);
      this.logger.log(`Room ${id} went to sleep.`);
    }
  }
}
