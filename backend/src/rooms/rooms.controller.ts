import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response as ExpressResponse } from "express";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import { hidePasswords } from "../audit/hide-passwords.js";
import { AllowRoles, CurrentAccount } from "../auth/session.guard.js";
import {
  ROOM_VIEWS,
  type Account,
  type BackupsResponse,
  type LogResponse,
  type RoomChange,
  type RoomDetails,
  type RoomStateChange,
  type RoomSummary,
  type RoomView,
} from "../contract.js";
import { fileName } from "../runner/protocol.js";
import { parse } from "../shared/parse.js";
import { commandBody, roomSettings } from "../shared/room-schemas.js";
import { sendFile } from "../shared/send-file.js";
import { gamesPerPlayer, roomName } from "./room-fields.js";
import { RoomsService, type Room } from "./rooms.service.js";
import { RunnerClient } from "./runner-client.js";

const changeBody: z.ZodType<RoomChange> = z.strictObject({
  name: roomName.optional(),
  isPublic: z.boolean().optional(),
  gamesPerPlayer: gamesPerPlayer.optional(),
  settings: roomSettings.optional(),
});
const stateBody: z.ZodType<RoomStateChange> = z.strictObject({
  action: z.enum(["start", "stop", "restart"]),
});
const moderatorBody = z.strictObject({ username: z.string().trim().min(1) });

@Controller("rooms")
export class RoomsController {
  constructor(
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentAccount() account: Account,
    @Query("view") query?: string,
  ): Promise<RoomSummary[]> {
    const view: RoomView = parse(z.enum(ROOM_VIEWS).default("mine"), query);
    if (view === "all" && account.role !== "admin") {
      throw new ForbiddenException("Only admins can see every room.");
    }
    return this.rooms.list(account, view);
  }

  /** The body is the generated game, as it is. */
  @Post()
  @AllowRoles("moderator", "admin")
  async create(
    @CurrentAccount() account: Account,
    @Query("name") name: string,
    @Req() request: Request,
  ): Promise<{ id: string }> {
    return {
      id: await this.rooms.create(account, parse(roomName, name), request),
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  details(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<RoomDetails> {
    return this.rooms.details(account, id);
  }

  @Patch(":id")
  @HttpCode(204)
  change(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.rooms.change(account, id, parse(changeBody, body));
  }

  @Delete(":id")
  @HttpCode(204)
  remove(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.rooms.remove(account, id);
  }

  @Post(":id/state")
  @HttpCode(204)
  changeState(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.rooms.changeState(account, id, parse(stateBody, body));
  }

  @Put(":id/players/:slot")
  @HttpCode(204)
  takeSlot(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
  ): Promise<void> {
    return this.rooms.takeSlot(account, id, slot);
  }

  @Delete(":id/players/:slot")
  @HttpCode(204)
  leaveSlot(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("slot", ParseIntPipe) slot: number,
  ): Promise<void> {
    return this.rooms.leaveSlot(account, id, slot);
  }

  @Get(":id/files/:name")
  async file(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("name") name: string,
    @Res() response: ExpressResponse,
  ): Promise<void> {
    const file: Response = await this.rooms.openFile(
      account,
      id,
      parse(fileName, name),
    );
    sendFile(file, name, response);
  }

  @Get(":id/log")
  @Header("Cache-Control", "no-store")
  async log(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Query("after") after?: string,
  ): Promise<LogResponse> {
    await this.rooms.findManagedGame(account, id);
    return this.runner.log(id, after ?? "");
  }

  @Post(":id/command")
  @HttpCode(204)
  async command(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    const { name }: Room = await this.rooms.findManagedGame(account, id);
    const { command } = parse(commandBody, body);
    await this.runner.command(id, command);
    await this.audit.record(
      account,
      "room.command",
      name,
      hidePasswords(command),
    );
  }

  @Get(":id/backups")
  @Header("Cache-Control", "no-store")
  async backups(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<BackupsResponse> {
    await this.rooms.findManagedGame(account, id);
    return this.runner.backups(id);
  }

  @Post(":id/backups")
  @HttpCode(204)
  async backUp(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    const { name }: Room = await this.rooms.findManagedGame(account, id);
    await this.runner.backUp(id);
    await this.audit.record(account, "room.back-up", name);
  }

  @Post(":id/backups/:name/restore")
  @HttpCode(204)
  restore(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("name") name: string,
  ): Promise<void> {
    return this.rooms.restore(account, id, parse(fileName, name));
  }

  @Post(":id/moderators")
  @AllowRoles("admin")
  @HttpCode(204)
  addModerator(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.rooms.addModerator(
      account,
      id,
      parse(moderatorBody, body).username,
    );
  }

  @Delete(":id/moderators/:userId")
  @AllowRoles("admin")
  @HttpCode(204)
  removeModerator(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("userId") userId: string,
  ): Promise<void> {
    return this.rooms.removeModerator(account, id, userId);
  }
}
