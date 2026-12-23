import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response as ExpressResponse } from "express";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import { hidePasswords } from "../audit/hide-passwords.js";
import { Public } from "../auth/session.guard.js";
import { CurrentViewer, type Viewer } from "../auth/viewer.js";
import type {
  BackupsResponse,
  LogResponse,
  CurrentRoomResponse,
  RoomChange,
  RoomStateChange,
  RoomSummary,
} from "../contract.js";
import { fileName } from "../runner/protocol.js";
import { parse } from "../shared/parse.js";
import { commandBody, roomSettings } from "../shared/room-schemas.js";
import { sendFile } from "../shared/send-file.js";
import { gamesPerPlayer, previousRoom, roomName } from "./room-fields.js";
import { RoomsService, type Room } from "./rooms.service.js";
import { RunnerClient } from "./runner-client.js";

const changeBody: z.ZodType<RoomChange> = z.strictObject({
  name: roomName.optional(),
  gamesPerPlayer: gamesPerPlayer.optional(),
  settings: roomSettings.optional(),
});
const stateBody: z.ZodType<RoomStateChange> = z.strictObject({
  action: z.enum(["start", "stop", "restart"]),
});
@Controller("rooms")
export class RoomsController {
  constructor(
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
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
    @Req() request: Request,
  ): Promise<{ id: string }> {
    return {
      id: await this.rooms.create(
        parse(roomName, name),
        request,
        parse(previousRoom, previous),
      ),
    };
  }

  @Public()
  @Get("current")
  @Header("Cache-Control", "no-store")
  async current(@CurrentViewer() viewer: Viewer): Promise<CurrentRoomResponse> {
    return { room: await this.rooms.current(viewer) };
  }

  @Post(":id/open")
  @HttpCode(204)
  open(@Param("id") id: string): Promise<void> {
    return this.rooms.open(id);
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
      name,
      hidePasswords(command),
    );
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
    await this.audit.record("admin", "room.back-up", name);
  }

  @Post(":id/backups/:name/restore")
  @HttpCode(204)
  restore(@Param("id") id: string, @Param("name") name: string): Promise<void> {
    return this.rooms.restore(id, parse(fileName, name));
  }
}
