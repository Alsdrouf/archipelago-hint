import type { Readable } from "node:stream";

import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { sql, type Kysely, type Transaction, type Selectable } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import type { Viewer } from "../auth/viewer.js";
import { CONFIG, type Config } from "../config.js";
import type {
  NewLobby,
  PreviousRoom,
  RoomChange,
  RoomDetails,
  LobbyEntry,
  RoomFile,
  RoomLobby,
  RoomPlayer,
  RoomState,
  RoomStateChange,
  RoomSummary,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import type {
  GameInfo,
  RoomContainer,
  RoomTarget,
} from "../runner/protocol.js";
import { newId } from "../shared/id.js";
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
  },
};

function toFiles(
  game: GameInfo,
  isWanted: (file: GameInfo["files"][number]) => boolean,
): RoomFile[] {
  return game.files
    .filter(isWanted)
    .map(({ name, size }): RoomFile => ({ name, size }));
}

@Injectable()
export class RoomsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Rooms");
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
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

  async list(): Promise<RoomSummary[]> {
    const [rooms, entries, containers] = await Promise.all([
      this.database
        .selectFrom("room")
        .selectAll()
        .orderBy("isCurrent", "desc")
        .orderBy("lastActiveAt", "desc")
        .execute(),
      this.database
        .selectFrom("roomEntry")
        .select(({ fn }) => ["roomId", fn.countAll<string>().as("count")])
        .groupBy("roomId")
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
      playerCount:
        room.stage === "game"
          ? room.game.players.length
          : Number(
              entries.find(({ roomId }): boolean => roomId === room.id)
                ?.count ?? 0,
            ),
      createdAt: room.createdAt.toISOString(),
      lastActiveAt: room.lastActiveAt.toISOString(),
    }));
  }

  private state(room: Room, container: RoomContainer | undefined): RoomState {
    if (room.stage !== "game") return room.stage;
    if (container?.state === "running") return "running";
    if (!room.enabled) return "stopped";
    return container?.state === "crashed" ? "crashed" : "sleeping";
  }

  /** What everyone sees. Null when there is no room. */
  async current(viewer: Viewer): Promise<RoomDetails | null> {
    const room: Room | undefined = await this.findCurrent();
    if (!room) return null;
    const { id, game } = room;
    const [containers, players, entries] = await Promise.all([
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
    ]);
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
      password: room.settings.password,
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
      .select(["id", "name", "game", "isReady", "playerId"])
      .where("roomId", "=", room.id)
      .orderBy("id")
      .execute();
    return {
      gamesPerPlayer: room.gamesPerPlayer,
      entries: entries.map(({ playerId, ...entry }): LobbyEntry => ({
        ...entry,
        isOwn: playerId === ownId,
      })),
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
          settings: JSON.stringify(NO_GAME.settings),
        })
        .execute(),
    );
    await this.audit.record("admin", "room.create", name);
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
        .values(entries.map((entry) => ({ ...entry, roomId: newRoomId })))
        .execute();
    });
    await this.audit.record(
      "admin",
      "room.reopen",
      name,
      previous === "keep" ? "Kept the previous game" : null,
    );
    return newRoomId;
  }

  async create(
    name: string,
    game: Readable,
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
            settings: JSON.stringify(info.settings),
          })
          .execute(),
      );
    } catch (error: unknown) {
      await this.runner.remove(id);
      throw error;
    }
    await this.audit.record("admin", "room.import", name);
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
    await this.audit.record("admin", "room.open", name);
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
    else if (old.stage === "game") await this.runner.stop(old.id);
  }

  async remove(id: string): Promise<void> {
    const { name }: Room = await this.findAny(id);
    await this.runner.remove(id);
    await this.database.deleteFrom("room").where("id", "=", id).execute();
    await this.audit.record("admin", "room.delete", name);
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
      name ?? room.name,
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
    if (action !== "start") await this.runner.stop(id);
    if (action !== "stop") await this.runner.start(id, room.settings, false);
    await this.audit.record("admin", `room.${action}`, room.name);
  }

  async restore(id: string, backup: string): Promise<void> {
    const { name }: Room = await this.findGame(id);
    const wasRunning: boolean = await this.isRunning(id);
    await this.runner.restore(id, backup);
    if (wasRunning) await this.start(id);
    await this.audit.record("admin", "room.restore", name, backup);
  }

  private async isRunning(id: string): Promise<boolean> {
    return (await this.runner.list()).some(
      ({ roomId, state }: RoomContainer): boolean =>
        roomId === id && state === "running",
    );
  }

  private async restartIfRunning(id: string): Promise<void> {
    if (!(await this.isRunning(id))) return;
    await this.runner.stop(id);
    await this.start(id);
  }

  private async start(id: string): Promise<void> {
    const { settings } = await this.find(id);
    await this.runner.start(id, settings, false);
  }

  // Playing

  /** Players only get the files that they play with. */
  async openFile(
    { isAdmin }: Viewer,
    id: string,
    name: string,
  ): Promise<Response> {
    const { game }: Room = await this.find(id);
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
    return room ? this.runner.start(room.id, room.settings, true) : null;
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
      await this.runner.stop(id);
      this.logger.log(`Room ${id} went to sleep.`);
    }
  }
}
