import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response as ExpressResponse } from "express";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import { hidePasswords } from "../audit/hide-passwords.js";
import { Public } from "../auth/session.guard.js";
import { CurrentViewer, rememberRoom, type Viewer } from "../auth/viewer.js";
import { CONFIG, type Config } from "../config.js";
import {
  ITEM_NAME_MAX,
  ROOM_PASSWORD_MAX,
  type RoomUnlock,
  type PlayerAction,
  type PlayerActionResponse,
  type ReachableResponse,
} from "../contract.js";
import type {
  BackupsResponse,
  LogResponse,
  CurrentRoomResponse,
  RoomChange,
  RoomDetails,
  RoomProgressResponse,
  RoomReopening,
  RoomStateChange,
  RoomSummary,
  SlotPasswordResponse,
  WatchResponse,
} from "../contract.js";
import { fileName } from "../runner/protocol.js";
import { parse } from "../shared/parse.js";
import {
  commandBody,
  oneLine,
  roomSettings,
  slotPasswordBody,
} from "../shared/room-schemas.js";
import { sendFile } from "../shared/send-file.js";
import { gamesPerPlayer, previousRoom, roomName } from "./room-fields.js";
import { getPlayerCommand } from "./player-command.js";
import { RoomLockGuard, WithoutRoomPassword } from "./room-lock.guard.js";
import { RoomsService, type Room } from "./rooms.service.js";
import { RunnerClient } from "./runner-client.js";
import { createWatchKey } from "./watch-key.js";

const changeBody: z.ZodType<RoomChange> = z.strictObject({
  name: roomName.optional(),
  gamesPerPlayer: gamesPerPlayer.optional(),
  settings: roomSettings.optional(),
});
const reopenBody: z.ZodType<RoomReopening> = z.strictObject({
  previous: previousRoom,
});
const stateBody: z.ZodType<RoomStateChange> = z.strictObject({
  action: z.enum(["start", "stop", "restart"]),
});
const playerActionBody: z.ZodType<PlayerAction> = z.discriminatedUnion(
  "action",
  [
    z.strictObject({ action: z.enum(["release", "collect", "free-hint"]) }),
    z.strictObject({
      action: z.enum(["item", "hint"]),
      item: z.string().trim().min(1).max(ITEM_NAME_MAX).regex(oneLine),
    }),
  ],
);
const unlockBody: z.ZodType<RoomUnlock> = z.strictObject({
  password: z.string().max(ROOM_PASSWORD_MAX),
});
/** How long the server gets to answer a command. */
const ANSWER_MS = 500;

@Controller("rooms")
@UseGuards(RoomLockGuard)
export class RoomsController {
  constructor(
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(): Promise<RoomSummary[]> {
    return this.rooms.list();
  }

  /** The body is the generated game, as it is. */
  @Post()
  async create(
    @Query("name") name: string,
    @Query("previous") previous: string,
    @Query("slotPasswords") slotPasswords: string | undefined,
    @Req() request: Request,
  ): Promise<{ id: string }> {
    return {
      id: await this.rooms.create(
        parse(roomName, name),
        request,
        slotPasswords === "true",
        parse(previousRoom, previous),
      ),
    };
  }

  @Public()
  @WithoutRoomPassword()
  @Get("current")
  @Header("Cache-Control", "no-store")
  current(@CurrentViewer() viewer: Viewer): Promise<CurrentRoomResponse> {
    return this.rooms.current(viewer);
  }

  @Public()
  @WithoutRoomPassword()
  @Post("current/unlock")
  @HttpCode(204)
  async unlock(
    @CurrentViewer() viewer: Viewer,
    @Res({ passthrough: true }) response: ExpressResponse,
    @Body() body: unknown,
  ): Promise<void> {
    const { password } = parse(unlockBody, body);
    const key: string | null = await this.rooms.unlock(viewer, password);
    if (key !== null) {
      const isSecure: boolean = this.config.siteOrigin.startsWith("https:");
      rememberRoom(response, key, isSecure);
    }
  }

  @Get(":id/details")
  @Header("Cache-Control", "no-store")
  details(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
  ): Promise<RoomDetails> {
    return this.rooms.details(id, viewer);
  }

  @Get(":id/progress")
  @Header("Cache-Control", "no-store")
  progress(@Param("id") id: string): Promise<RoomProgressResponse> {
    return this.rooms.progress(id);
  }

  @Post(":id/open")
  @HttpCode(204)
  open(@Param("id") id: string): Promise<void> {
    return this.rooms.open(id);
  }

  @Post(":id/lobby")
  async reopen(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<{ id: string }> {
    return {
      id: await this.rooms.reopenLobby(id, parse(reopenBody, body).previous),
    };
  }

  @Patch(":id")
  @HttpCode(204)
  change(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    return this.rooms.change(id, parse(changeBody, body));
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string): Promise<void> {
    return this.rooms.remove(id);
  }

  @Post(":id/state")
  @HttpCode(204)
  changeState(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    return this.rooms.changeState(id, parse(stateBody, body));
  }

  @Public()
  @Get(":id/files/:name")
  async file(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("name") name: string,
    @Res() response: ExpressResponse,
  ): Promise<void> {
    const file: Response = await this.rooms.openFile(
      viewer,
      id,
      parse(fileName, name),
    );
    sendFile(file, name, response);
  }

  @Get(":id/log")
  @Header("Cache-Control", "no-store")
  async log(
    @Param("id") id: string,
    @Query("after") after?: string,
  ): Promise<LogResponse> {
    await this.rooms.findGame(id);
    return this.runner.log(id, after ?? "");
  }

  @Post(":id/command")
  @HttpCode(204)
  async command(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    const { name }: Room = await this.rooms.findGame(id);
    const { command } = parse(commandBody, body);
    await this.runner.command(id, command);
    await this.audit.record(
      "admin",
      "room.command",
      { id, name },
      hidePasswords(command),
    );
  }

  /** The same as typing the command, but nobody has to know it. */
  @Post(":id/players/:slot/action")
  @HttpCode(200)
  async act(
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
    @Body() body: unknown,
  ): Promise<PlayerActionResponse> {
    const { name, game }: Room = await this.rooms.findGame(id);
    const player = game.players.find((one): boolean => one.slot === slot);
    if (!player) throw new NotFoundException("This player doesn't exist.");
    const command: string = getPlayerCommand(
      player.name,
      parse(playerActionBody, body),
    );
    const before: string = new Date().toISOString();
    await this.runner.command(id, command);
    await this.audit.record("admin", "room.command", { id, name }, command);
    await new Promise<void>((done): void => void setTimeout(done, ANSWER_MS));
    const { lines } = await this.runner.log(id, before);
    return { answer: lines.map(({ text }): string => text) };
  }

  /** For the console, which only has the text that the server prints. */
  @Post(":id/players/:slot/watch")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async watch(
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
  ): Promise<WatchResponse> {
    const { game }: Room = await this.rooms.findGame(id);
    if (!game.players.some((one): boolean => one.slot === slot)) {
      throw new NotFoundException("This player doesn't exist.");
    }
    const { key, hash } = createWatchKey();
    const { needsRestart } = await this.runner.allowWatching(id, slot, hash);
    return { key: needsRestart ? null : key };
  }

  @Public()
  @Put(":id/players/:slot/password")
  lock(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
    @Body() body: unknown,
  ): Promise<SlotPasswordResponse> {
    return this.rooms.setSlotPassword(
      viewer,
      id,
      slot,
      parse(slotPasswordBody, body),
    );
  }

  @Public()
  @Get(":id/reachable")
  @Header("Cache-Control", "no-store")
  async reachable(@Param("id") id: string): Promise<ReachableResponse> {
    await this.rooms.findGame(id);
    return this.runner.reachable(id);
  }

  @Get(":id/backups")
  @Header("Cache-Control", "no-store")
  async backups(@Param("id") id: string): Promise<BackupsResponse> {
    await this.rooms.findGame(id);
    return this.runner.backups(id);
  }

  @Post(":id/backups")
  @HttpCode(204)
  async backUp(@Param("id") id: string): Promise<void> {
    const { name }: Room = await this.rooms.findGame(id);
    await this.runner.backUp(id);
    await this.audit.record("admin", "room.back-up", { id, name });
  }

  @Post(":id/backups/:name/restore")
  @HttpCode(204)
  restore(@Param("id") id: string, @Param("name") name: string): Promise<void> {
    return this.rooms.restore(id, parse(fileName, name));
  }
}
