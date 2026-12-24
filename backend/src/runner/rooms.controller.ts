import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as z from "zod";

import {
  YAML_MAX,
  type BackupsResponse,
  type ReachableResponse,
  type RoomProgressResponse,
  type SlotPasswordResponse,
  type LogResponse,
} from "../contract.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { parse } from "../shared/parse.js";
import { pipeTo } from "../shared/pipe-to.js";
import { commandBody, roomSettings } from "../shared/room-schemas.js";
import { Games } from "./games.js";
import {
  fileName,
  roomId,
  slotPasswordHash,
  slotPasswords,
  type CheckedEntry,
  type GameInfo,
  type Generation,
  type RoomContainer,
  type RoomTarget,
} from "./protocol.js";
import { QueueFullError } from "./queue.js";
import { Progress } from "./progress.js";
import { Reachable } from "./reachable.js";
import { RoomContainers } from "./room-containers.js";
import { RoomFiles } from "./room-files.js";

const BACKUP_EVERY_MS: number = 60 * 60 * 1000;
/** Keeps clients that try again and again from starting it each time. */
const CRASH_PAUSE_MS = 60_000;

const ADDRESS = /^[\w.:[\]-]+$/;

const startBody = z.strictObject({
  settings: roomSettings,
  slotPasswords,
  /** Someone connected, rather than the admin starting it. */
  isWake: z.boolean(),
});
const checkBody = z.strictObject({ yaml: z.string().max(YAML_MAX) });
const generateBody = z.strictObject({
  address: z.string().regex(ADDRESS),
  players: z.array(z.string().max(YAML_MAX)).min(1),
});
const slotPasswordBody = z.strictObject({ hash: slotPasswordHash.nullable() });
const watchBody = z.strictObject({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
const address = z.string().regex(ADDRESS);

@Controller("rooms")
@UseGuards(InternalGuard)
export class RunnerController implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Runner");
  /** The last thing to do for each room, so that they happen in turn. */
  private readonly queues: Map<string, Promise<unknown>> = new Map<
    string,
    Promise<unknown>
  >();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(RoomFiles) private readonly files: RoomFiles,
    @Inject(RoomContainers) private readonly containers: RoomContainers,
    @Inject(Games) private readonly games: Games,
    @Inject(Progress) private readonly progress: Progress,
    @Inject(Reachable) private readonly reachable: Reachable,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(
      (): void => void this.backUpRunning(),
      BACKUP_EVERY_MS,
    );
  }

  /** The rooms go on without the runner, so an update doesn't stop a game. */
  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private inTurn<T>(id: string, action: () => Promise<T>): Promise<T> {
    const before: Promise<unknown> = this.queues.get(id) ?? Promise.resolve();
    const result: Promise<T> = before.then(action);
    const done: Promise<unknown> = result
      .catch((): null => null)
      .then((): void => {
        if (this.queues.get(id) === done) this.queues.delete(id);
      });
    this.queues.set(id, done);
    return result;
  }

  private async backUpRunning(): Promise<void> {
    try {
      for (const { roomId: id, state } of await this.containers.list()) {
        if (state === "running") {
          await this.inTurn(id, (): Promise<void> => this.backUpIfNew(id));
        }
      }
    } catch (error: unknown) {
      this.logger.error(`Couldn't back up the rooms: ${String(error)}`);
    }
  }

  private async backUpIfNew(id: string): Promise<void> {
    try {
      if (await this.files.hasNewProgress(id)) {
        await this.files.backUp(id, "auto");
      }
    } catch (error: unknown) {
      this.logger.error(`Couldn't back up ${id}: ${String(error)}`);
    }
  }

  @Get()
  list(): Promise<RoomContainer[]> {
    return this.containers.list();
  }

  /** Takes the generated game as it is, and reads it. */
  @Put(":id/game")
  async create(
    @Param("id") id: string,
    @Query("address") roomAddress: string,
    @Req() request: Request,
  ): Promise<GameInfo> {
    parse(roomId, id);
    try {
      return await this.games.add(id, parse(address, roomAddress), request);
    } catch (error: unknown) {
      await this.files.remove(id);
      throw error;
    }
  }

  /** Checks the settings of a player, for one game or more. */
  @Post(":id/check")
  @HttpCode(200)
  async check(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<CheckedEntry[]> {
    try {
      return await this.games.check(
        parse(roomId, id),
        parse(checkBody, body).yaml,
      );
    } catch (error: unknown) {
      if (error instanceof QueueFullError) {
        throw new ServiceUnavailableException(
          "Too many files are being checked. Try again in a minute.",
        );
      }
      throw error;
    }
  }

  @Post(":id/generation")
  @HttpCode(202)
  generate(@Param("id") id: string, @Body() body: unknown): void {
    const { address: roomAddress, players } = parse(generateBody, body);
    this.games.generate(parse(roomId, id), roomAddress, players);
  }

  @Get(":id/generation")
  generation(@Param("id") id: string): Generation {
    const status: Generation | null = this.games.status(parse(roomId, id));
    if (!status) throw new NotFoundException();
    return status;
  }

  @Delete(":id/generation")
  @HttpCode(204)
  async forgetGeneration(@Param("id") id: string): Promise<void> {
    await this.games.forget(parse(roomId, id));
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Param("id") id: string): Promise<void> {
    parse(roomId, id);
    await this.games.forget(id);
    await this.reachable.forget(id);
    await this.progress.forget(id);
    await this.inTurn(id, async (): Promise<void> => {
      await this.containers.stop(id);
      await this.files.remove(id);
    });
  }

  @Post(":id/start")
  start(@Param("id") id: string, @Body() body: unknown): Promise<RoomTarget> {
    parse(roomId, id);
    const {
      settings,
      slotPasswords: passwords,
      isWake,
    } = parse(startBody, body);
    return this.inTurn(id, async (): Promise<RoomTarget> => {
      if (
        isWake &&
        (await this.containers.hasJustCrashed(id, CRASH_PAUSE_MS))
      ) {
        throw new ConflictException("This room has just crashed.");
      }
      return this.containers.start(id, settings, passwords);
    });
  }

  @Post(":id/stop")
  @HttpCode(204)
  async stop(@Param("id") id: string): Promise<void> {
    parse(roomId, id);
    await this.inTurn(id, async (): Promise<void> => {
      await this.containers.stop(id);
      await this.backUpIfNew(id);
    });
  }

  @Get(":id/log")
  async log(
    @Param("id") id: string,
    @Query("after") after?: string,
  ): Promise<LogResponse> {
    parse(roomId, id);
    const time: string | undefined = parse(
      z.iso.datetime().optional(),
      after === "" ? undefined : after,
    );
    return { lines: await this.containers.log(id, time ?? null) };
  }

  /** What happened in the game, for Discord. */
  @Get(":id/events")
  async events(
    @Param("id") id: string,
    @Query("after") after: string,
  ): Promise<LogResponse> {
    return {
      lines: await this.containers.events(
        parse(roomId, id),
        parse(z.iso.datetime(), after),
      ),
    };
  }

  @Get(":id/progress")
  findProgress(@Param("id") id: string): Promise<RoomProgressResponse> {
    return this.progress.find(parse(roomId, id));
  }

  @Get(":id/reachable")
  findReachable(@Param("id") id: string): Promise<ReachableResponse> {
    return this.reachable.find(parse(roomId, id));
  }

  @Post(":id/command")
  @HttpCode(204)
  async command(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    parse(roomId, id);
    if (
      !(await this.containers.command(id, parse(commandBody, body).command))
    ) {
      throw new ConflictException("The room isn't running.");
    }
  }

  /** For a room that runs. Others get the passwords when they start. */
  @Put(":id/slots/:slot/password")
  setSlotPassword(
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
    @Body() body: unknown,
  ): Promise<SlotPasswordResponse> {
    const { hash } = parse(slotPasswordBody, body);
    parse(roomId, id);
    return this.inTurn(id, async (): Promise<SlotPasswordResponse> => ({
      needsRestart: !(await this.containers.setSlotPassword(id, slot, hash)),
    }));
  }

  @Post(":id/slots/:slot/watch")
  @HttpCode(200)
  async allowWatching(
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
    @Body() body: unknown,
  ): Promise<{ needsRestart: boolean }> {
    const { hash } = parse(watchBody, body);
    parse(roomId, id);
    return {
      needsRestart: !(await this.containers.allowWatching(id, slot, hash)),
    };
  }

  @Get(":id/files/:name")
  async file(
    @Param("id") id: string,
    @Param("name") name: string,
    @Res() response: Response,
  ): Promise<void> {
    const found = await this.files.openGameFile(
      parse(roomId, id),
      parse(fileName, name),
    );
    if (!found) throw new NotFoundException("This file no longer exists.");
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Length", found.size);
    pipeTo(response, found.stream);
  }

  @Get(":id/backups")
  async backups(@Param("id") id: string): Promise<BackupsResponse> {
    return { backups: await this.files.listBackups(parse(roomId, id)) };
  }

  @Post(":id/backups")
  @HttpCode(204)
  async backUp(@Param("id") id: string): Promise<void> {
    parse(roomId, id);
    await this.inTurn(id, async (): Promise<void> => {
      // Otherwise the last minute could be missing.
      if (await this.containers.command(id, "/save")) {
        await new Promise<void>((done): void => void setTimeout(done, 500));
      }
      if (!(await this.files.backUp(id, "manual"))) {
        throw new ConflictException("Nobody has played in this room yet.");
      }
    });
  }

  /** Leaves the room stopped. The API starts it again if it should run. */
  @Post(":id/backups/:name/restore")
  @HttpCode(204)
  async restore(
    @Param("id") id: string,
    @Param("name") name: string,
  ): Promise<void> {
    parse(roomId, id);
    parse(fileName, name);
    await this.inTurn(id, async (): Promise<void> => {
      await this.containers.stop(id);
      await this.files.backUp(id, "restore").catch((error: unknown): void => {
        // A damaged save is a good reason to go back to an older one.
        this.logger.warn(`The save of ${id} is damaged: ${String(error)}`);
      });
      if (!(await this.files.restore(id, name))) {
        throw new NotFoundException("This backup no longer exists.");
      }
    });
  }
}
