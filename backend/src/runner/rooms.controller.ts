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
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
  UseGuards,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as z from "zod";

import type { BackupsResponse, LogResponse } from "../contract.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { parse } from "../shared/parse.js";
import { commandBody, roomSettings } from "../shared/room-schemas.js";
import {
  fileName,
  gameInfo,
  roomId,
  type GameInfo,
  type RoomContainer,
  type RoomTarget,
} from "./protocol.js";
import { RoomContainers } from "./room-containers.js";
import { FileTooLargeError, RoomFiles } from "./room-files.js";

const BACKUP_EVERY_MS: number = 60 * 60 * 1000;
/** Keeps clients that try again and again from starting it each time. */
const CRASH_PAUSE_MS = 60_000;

const startBody = z.strictObject({
  settings: roomSettings,
  /** Someone connected, rather than a moderator starting it. */
  isWake: z.boolean(),
});
const readResult = z.union([
  z.object({ game: gameInfo }),
  z.object({ problem: z.string() }),
]);
const address = z.string().regex(/^[\w.:[\]-]+$/);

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
      for (const { roomId: id, state } of await this.containers.list(false)) {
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
  list(@Query("memory") memory?: string): Promise<RoomContainer[]> {
    return this.containers.list(memory === "true");
  }

  /** Takes the generated game as it is, and reads it. */
  @Put(":id/game")
  async create(
    @Param("id") id: string,
    @Query("address") roomAddress: string,
    @Req() request: Request,
  ): Promise<GameInfo> {
    parse(roomId, id);
    parse(address, roomAddress);
    try {
      await this.files.create(id, request);
      const output: string = await this.containers.readGame(id, roomAddress);
      const result = readResult.safeParse(
        JSON.parse(output.trim().split("\n").at(-1) || "null"),
      );
      if (!result.success) {
        this.logger.error(`Reading a game printed: ${output.slice(-500)}`);
        throw new UnprocessableEntityException(
          "This game is too large to be read.",
        );
      }
      if ("problem" in result.data) {
        throw new UnprocessableEntityException(result.data.problem);
      }
      await this.files.seal(id);
      return result.data.game;
    } catch (error: unknown) {
      await this.files.remove(id);
      if (error instanceof FileTooLargeError) {
        throw new PayloadTooLargeException("This file is too large.");
      }
      throw error;
    }
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Param("id") id: string): Promise<void> {
    parse(roomId, id);
    await this.inTurn(id, async (): Promise<void> => {
      await this.containers.stop(id);
      await this.files.remove(id);
    });
  }

  @Post(":id/start")
  start(@Param("id") id: string, @Body() body: unknown): Promise<RoomTarget> {
    parse(roomId, id);
    const { settings, isWake } = parse(startBody, body);
    return this.inTurn(id, async (): Promise<RoomTarget> => {
      if (
        isWake &&
        (await this.containers.hasJustCrashed(id, CRASH_PAUSE_MS))
      ) {
        throw new ConflictException("This room has just crashed.");
      }
      return this.containers.start(id, settings);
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
    found.stream.on("error", (): void => void response.destroy());
    found.stream.pipe(response);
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
