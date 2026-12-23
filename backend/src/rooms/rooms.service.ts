import type { Readable } from "node:stream";

import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { sql, type Kysely, type Selectable } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import { CONFIG, type Config } from "../config.js";
import type {
  Account,
  RoomChange,
  RoomDetails,
  LobbyEntry,
  RoomFile,
  RoomLobby,
  RoomPlayer,
  RoomState,
  RoomStateChange,
  RoomSummary,
  RoomView,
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
const PORT_LOCK = 28_000;

export type Room = Selectable<Database["room"]>;

type Person = { id: string; username: string };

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

  // Rights

  /** Someone with the link may see a room. */
  async find(id: string): Promise<Room> {
    const room: Room | undefined = await this.database
      .selectFrom("room")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!room) throw new NotFoundException("This room doesn't exist.");
    return room;
  }

  async canManage(account: Account, room: Room): Promise<boolean> {
    if (account.role === "admin") return true;
    // Someone who is no moderator anymore also loses their own rooms.
    if (account.role !== "moderator") return false;
    if (room.ownerId === account.id) return true;
    const assigned = await this.database
      .selectFrom("roomModerator")
      .select("userId")
      .where("roomId", "=", room.id)
      .where("userId", "=", account.id)
      .executeTakeFirst();
    return assigned !== undefined;
  }

  async findManaged(account: Account, id: string): Promise<Room> {
    const room: Room = await this.find(id);
    if (!(await this.canManage(account, room))) {
      throw new ForbiddenException("You don't manage this room.");
    }
    return room;
  }

  /** For what only makes sense once there is a game. */
  async findManagedGame(account: Account, id: string): Promise<Room> {
    const room: Room = await this.findManaged(account, id);
    if (room.stage !== "game") {
      throw new ConflictException("This room has no game yet.");
    }
    return room;
  }

  private canDelete(account: Account, room: Room): boolean {
    return account.role === "admin" || room.ownerId === account.id;
  }

  // Showing

  async list(account: Account, view: RoomView): Promise<RoomSummary[]> {
    let query = this.database
      .selectFrom("room")
      .leftJoin("user", "user.id", "room.ownerId")
      .selectAll("room")
      .select("user.displayUsername as owner")
      .orderBy("room.createdAt", "desc");
    if (view === "public") query = query.where("room.isPublic", "=", true);
    if (view === "mine") {
      query = query.where((expression) =>
        expression.or([
          expression("room.ownerId", "=", account.id),
          expression(
            "room.id",
            "in",
            expression
              .selectFrom("roomModerator")
              .select("roomId")
              .where("userId", "=", account.id),
          ),
          expression(
            "room.id",
            "in",
            expression
              .selectFrom("roomPlayer")
              .select("roomId")
              .where("userId", "=", account.id),
          ),
          expression(
            "room.id",
            "in",
            expression
              .selectFrom("roomEntry")
              .select("roomId")
              .where("userId", "=", account.id),
          ),
        ]),
      );
    }
    const [rooms, own, entries, containers] = await Promise.all([
      query.execute(),
      this.database
        .selectFrom("roomPlayer")
        .select(["roomId", "slot"])
        .where("userId", "=", account.id)
        .execute(),
      // The players of the rooms that don't have a game yet.
      this.database
        .selectFrom("roomEntry")
        .innerJoin("room", "room.id", "roomEntry.roomId")
        .select(["roomId", "roomEntry.name", "userId"])
        .where("stage", "!=", "game")
        .execute(),
      this.runner.list(view === "all"),
    ]);
    return rooms.map((room): RoomSummary => {
      const container: RoomContainer | undefined = containers.find(
        ({ roomId }: RoomContainer): boolean => roomId === room.id,
      );
      const inLobby = entries.filter(
        ({ roomId }): boolean => roomId === room.id,
      );
      const ownEntries = inLobby.filter(
        ({ userId }): boolean => userId === account.id,
      );
      return {
        id: room.id,
        name: room.name,
        state: this.state(room, container),
        port: room.port,
        owner: room.owner,
        playerCount: room.game.players.length + inLobby.length,
        ownSlots: [
          ...ownEntries,
          ...room.game.players.filter(({ slot }): boolean =>
            own.some(
              (one): boolean => one.roomId === room.id && one.slot === slot,
            ),
          ),
        ].map(({ name }): string => name),
        createdAt: room.createdAt.toISOString(),
        lastActiveAt: room.lastActiveAt.toISOString(),
        memoryBytes: container?.memoryBytes ?? null,
      };
    });
  }

  private state(room: Room, container: RoomContainer | undefined): RoomState {
    if (room.stage !== "game") return room.stage;
    if (container?.state === "running") return "running";
    if (!room.enabled) return "stopped";
    return container?.state === "crashed" ? "crashed" : "sleeping";
  }

  async details(account: Account, id: string): Promise<RoomDetails> {
    const room: Room = await this.find(id);
    const [isManager, containers, players] = await Promise.all([
      this.canManage(account, room),
      this.runner.list(false),
      this.database
        .selectFrom("roomPlayer")
        .innerJoin("user", "user.id", "roomPlayer.userId")
        .select([
          "roomPlayer.slot",
          "user.id",
          "user.displayUsername as username",
        ])
        .where("roomId", "=", id)
        .execute(),
    ]);
    const { game } = room;
    return {
      id,
      name: room.name,
      state: this.state(
        room,
        containers.find(({ roomId }): boolean => roomId === id),
      ),
      port: room.port,
      password: room.settings.password,
      lobby: await this.lobby(room, isManager),
      version: game.version,
      players: game.players.map((player): RoomPlayer => {
        const found = players.find(({ slot }): boolean => slot === player.slot);
        return {
          ...player,
          files: toFiles(
            game,
            ({ slot, isSpoiler }): boolean =>
              slot === player.slot && !isSpoiler,
          ),
          account: found ? { id: found.id, username: found.username } : null,
        };
      }),
      management: isManager
        ? {
            settings: room.settings,
            isPublic: room.isPublic,
            owner: await this.username(room.ownerId),
            moderators: await this.moderators(id),
            otherFiles: toFiles(
              game,
              ({ slot, isSpoiler }): boolean => slot === null || isSpoiler,
            ),
            canChooseModerators: account.role === "admin",
            canDelete: this.canDelete(account, room),
          }
        : null,
    };
  }

  private async lobby(
    room: Room,
    isManager: boolean,
  ): Promise<RoomLobby | null> {
    if (room.stage === "game") return null;
    const entries = await this.database
      .selectFrom("roomEntry")
      .innerJoin("user", "user.id", "roomEntry.userId")
      .select([
        "roomEntry.id",
        "roomEntry.name",
        "game",
        "isReady",
        "user.id as userId",
        "user.displayUsername as username",
      ])
      .where("roomId", "=", room.id)
      .orderBy("roomEntry.id")
      .execute();
    return {
      gamesPerPlayer: room.gamesPerPlayer,
      entries: entries.map(({ userId, username, ...entry }): LobbyEntry => ({
        ...entry,
        account: { id: userId, username },
      })),
      problem: room.generation?.problem ?? null,
      log: isManager ? (room.generation?.log ?? null) : null,
    };
  }

  private async username(id: string | null): Promise<string | null> {
    if (id === null) return null;
    const user = await this.database
      .selectFrom("user")
      .select("displayUsername")
      .where("id", "=", id)
      .executeTakeFirst();
    return user?.displayUsername ?? null;
  }

  private moderators(id: string): Promise<Person[]> {
    return this.database
      .selectFrom("roomModerator")
      .innerJoin("user", "user.id", "roomModerator.userId")
      .select(["user.id", "user.displayUsername as username"])
      .where("roomId", "=", id)
      .orderBy("user.username")
      .execute();
  }

  // Making and deleting

  /** Where games connect. */
  address({ port }: Pick<Room, "port">): string {
    return `${this.config.rooms.addresses.domain}:${String(port)}`;
  }

  async createLobby(
    account: Account,
    name: string,
    gamesPerPlayer: number,
  ): Promise<string> {
    const id: string = newId();
    await this.takePort(id, name, account, "lobby", gamesPerPlayer);
    await this.audit.record(account, "room.create", name);
    return id;
  }

  async create(
    account: Account,
    name: string,
    game: Readable,
  ): Promise<string> {
    const id: string = newId();
    // The port is taken first, as the players' files have it in them.
    const port: number = await this.takePort(id, name, account, "game");
    try {
      const info: GameInfo = await this.runner.create(
        id,
        this.address({ port }),
        game,
      );
      await this.database
        .updateTable("room")
        .set({
          game: JSON.stringify(info),
          settings: JSON.stringify(info.settings),
          enabled: true,
        })
        .where("id", "=", id)
        .execute();
      await this.audit.record(account, "room.import", name);
      return id;
    } catch (error: unknown) {
      await this.database.deleteFrom("room").where("id", "=", id).execute();
      throw error;
    }
  }

  private async takePort(
    id: string,
    name: string,
    account: Account,
    stage: "lobby" | "game",
    gamesPerPlayer = 1,
  ): Promise<number> {
    const { firstPort, lastPort } = this.config.rooms.addresses;
    return this.database.transaction().execute(async (transaction) => {
      // One at a time, so that two rooms don't get the same.
      await sql`select pg_advisory_xact_lock(${PORT_LOCK})`.execute(
        transaction,
      );
      const rooms = await transaction
        .selectFrom("room")
        .select("port")
        .execute();
      const taken: Set<number> = new Set<number>(
        rooms.map(({ port }): number => port),
      );
      let port: number = firstPort;
      while (taken.has(port)) port += 1;
      if (port > lastPort) {
        throw new ConflictException(
          "Every port for rooms is in use. Delete a room, or ask an admin to add ports.",
        );
      }
      const empty: GameInfo = {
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
        },
      };
      await transaction
        .insertInto("room")
        .values({
          id,
          name,
          port,
          ownerId: account.id,
          enabled: false,
          stage,
          gamesPerPlayer,
          game: JSON.stringify(empty),
          settings: JSON.stringify(empty.settings),
        })
        .execute();
      return port;
    });
  }

  async remove(account: Account, id: string): Promise<void> {
    const room: Room = await this.findManaged(account, id);
    if (!this.canDelete(account, room)) {
      throw new ForbiddenException("Only its owner or an admin can delete it.");
    }
    await this.runner.remove(id);
    await this.database.deleteFrom("room").where("id", "=", id).execute();
    await this.audit.record(account, "room.delete", room.name);
  }

  // Managing

  async change(
    account: Account,
    id: string,
    { name, isPublic, gamesPerPlayer, settings }: RoomChange,
  ): Promise<void> {
    const room: Room = await this.findManaged(account, id);
    const isEmpty: boolean =
      name === undefined &&
      isPublic === undefined &&
      gamesPerPlayer === undefined &&
      !settings;
    if (isEmpty) return;
    await this.database
      .updateTable("room")
      .set({
        ...(isPublic !== undefined && { isPublic }),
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
      isPublic !== undefined &&
        isPublic !== room.isPublic &&
        (isPublic ? "Now public" : "Now private"),
      gamesPerPlayer !== undefined &&
        gamesPerPlayer !== room.gamesPerPlayer &&
        `Games per player: ${String(gamesPerPlayer)}`,
      settings !== undefined && "Server settings",
    ];
    await this.audit.record(
      account,
      "room.change",
      name ?? room.name,
      changes.filter(Boolean).join(", ") || null,
    );
  }

  async changeState(
    account: Account,
    id: string,
    { action }: RoomStateChange,
  ): Promise<void> {
    const room: Room = await this.findManagedGame(account, id);
    await this.database
      .updateTable("room")
      .set({ enabled: action !== "stop", lastActiveAt: new Date() })
      .where("id", "=", id)
      .execute();
    if (action !== "start") await this.runner.stop(id);
    if (action !== "stop") await this.runner.start(id, room.settings, false);
    await this.audit.record(account, `room.${action}`, room.name);
  }

  async restore(account: Account, id: string, backup: string): Promise<void> {
    const { name }: Room = await this.findManagedGame(account, id);
    const wasRunning: boolean = await this.isRunning(id);
    await this.runner.restore(id, backup);
    if (wasRunning) await this.start(id);
    await this.audit.record(account, "room.restore", name, backup);
  }

  private async isRunning(id: string): Promise<boolean> {
    return (await this.runner.list(false)).some(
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

  async addModerator(
    account: Account,
    id: string,
    username: string,
  ): Promise<void> {
    const { name }: Room = await this.find(id);
    const user = await this.database
      .selectFrom("user")
      .select(["id", "role", "displayUsername"])
      .where("username", "=", username.toLowerCase())
      .executeTakeFirst();
    if (!user) throw new NotFoundException("There is no user with this name.");
    if (user.role === "user") {
      throw new ConflictException(
        "This account isn't a moderator. Change its role first, on the users page.",
      );
    }
    await this.database
      .insertInto("roomModerator")
      .values({ roomId: id, userId: user.id })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    await this.audit.record(
      account,
      "room.add-moderator",
      name,
      user.displayUsername,
    );
  }

  async removeModerator(
    account: Account,
    id: string,
    userId: string,
  ): Promise<void> {
    const { name }: Room = await this.find(id);
    await this.database
      .deleteFrom("roomModerator")
      .where("roomId", "=", id)
      .where("userId", "=", userId)
      .execute();
    await this.audit.record(
      account,
      "room.remove-moderator",
      name,
      await this.username(userId),
    );
  }

  // Playing

  async takeSlot(account: Account, id: string, slot: number): Promise<void> {
    const { game } = await this.find(id);
    if (!game.players.some((player): boolean => player.slot === slot)) {
      throw new NotFoundException("This room has no such player.");
    }
    await this.database
      .insertInto("roomPlayer")
      .values({ roomId: id, slot, userId: account.id })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    const taken = await this.database
      .selectFrom("roomPlayer")
      .select("userId")
      .where("roomId", "=", id)
      .where("slot", "=", slot)
      .executeTakeFirst();
    if (taken?.userId !== account.id) {
      throw new ConflictException("Someone else already plays this one.");
    }
  }

  async leaveSlot(account: Account, id: string, slot: number): Promise<void> {
    const isManager: boolean = await this.canManage(
      account,
      await this.find(id),
    );
    let query = this.database
      .deleteFrom("roomPlayer")
      .where("roomId", "=", id)
      .where("slot", "=", slot);
    if (!isManager) query = query.where("userId", "=", account.id);
    await query.execute();
  }

  async openFile(
    account: Account,
    id: string,
    name: string,
  ): Promise<Response> {
    const room: Room = await this.find(id);
    const file = room.game.files.find((one): boolean => one.name === name);
    if (
      !file ||
      ((file.isSpoiler || file.slot === null) &&
        !(await this.canManage(account, room)))
    ) {
      throw new NotFoundException("This file doesn't exist.");
    }
    return this.runner.file(id, name);
  }

  // For the gateway

  /** Someone connects. Null when there is no room, or a moderator stopped it. */
  async wake(port: number): Promise<RoomTarget | null> {
    const room = await this.database
      .updateTable("room")
      .set({ lastActiveAt: new Date() })
      .where("port", "=", port)
      .where("enabled", "=", true)
      .returning(["id", "settings"])
      .executeTakeFirst();
    return room ? this.runner.start(room.id, room.settings, true) : null;
  }

  async markActive(ports: number[]): Promise<void> {
    await this.database
      .updateTable("room")
      .set({ lastActiveAt: new Date() })
      .where("port", "in", ports)
      .execute();
  }

  private async sleepUnused(): Promise<void> {
    const running: string[] = (await this.runner.list(false))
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
      .where("lastActiveAt", "<", before)
      .execute();
    for (const { id } of unused) {
      await this.runner.stop(id);
      this.logger.log(`Room ${id} went to sleep.`);
    }
  }
}
