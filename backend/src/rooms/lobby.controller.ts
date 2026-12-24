import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import * as z from "zod";

import { Public } from "../auth/session.guard.js";
import { CurrentViewer, rememberPlayer, type Viewer } from "../auth/viewer.js";
import { CONFIG, type Config } from "../config.js";
import {
  YAML_MAX,
  type EntryChange,
  type EntryYaml,
  type GameChoice,
  type GameForm,
  type NewGeneration,
  type NewLobby,
  type ReadyChange,
} from "../contract.js";
import { parse } from "../shared/parse.js";
import { slotPassword, slotPasswordBody } from "../shared/room-schemas.js";
import { LobbyService, MAX_ENTRIES } from "./lobby.service.js";
import { RoomLockGuard, WithoutRoomPassword } from "./room-lock.guard.js";
import { gamesPerPlayer, previousRoom, roomName } from "./room-fields.js";
import { RoomsService } from "./rooms.service.js";
import { RunnerClient } from "./runner-client.js";

const lobbyBody: z.ZodType<NewLobby> = z.strictObject({
  name: roomName,
  gamesPerPlayer,
  slotPasswords: z.boolean().default(false),
  previous: previousRoom,
});
const entryBody: z.ZodType<EntryChange> = z.strictObject({
  yaml: z.string().min(1).max(YAML_MAX, "is too long"),
  password: slotPassword.nullable().optional(),
});
const readyBody: z.ZodType<ReadyChange> = z.strictObject({
  isReady: z.boolean(),
});
const generationBody: z.ZodType<NewGeneration> = z.strictObject({
  notReady: z.array(z.int()).max(MAX_ENTRIES).default([]),
});

@Controller()
@UseGuards(RoomLockGuard)
export class LobbyController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(LobbyService) private readonly lobby: LobbyService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
  ) {}

  @Public()
  @WithoutRoomPassword()
  @Get("games")
  games(): Promise<GameChoice[]> {
    return this.lobby.listGames();
  }

  @Public()
  @WithoutRoomPassword()
  @Get("games/template")
  template(@Query("name") name: string): Promise<EntryYaml> {
    return this.runner.template(parse(z.string(), name));
  }

  @Public()
  @WithoutRoomPassword()
  @Get("games/form")
  form(@Query("name") name: string): Promise<GameForm> {
    return this.runner.form(parse(z.string(), name));
  }

  @Post("rooms/lobby")
  async create(@Body() body: unknown): Promise<{ id: string }> {
    return { id: await this.rooms.createLobby(parse(lobbyBody, body)) };
  }

  @Public()
  @Post("rooms/:id/entries")
  @HttpCode(204)
  add(
    @CurrentViewer() viewer: Viewer,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    const change: EntryChange = parse(entryBody, body);
    // From now on, only this browser and the admin can change them.
    const playerId: string =
      viewer.playerId ??
      rememberPlayer(response, this.config.siteOrigin.startsWith("https:"));
    return this.lobby.add(viewer, playerId, id, change);
  }

  @Public()
  @Get("rooms/:id/entries/:entry")
  @Header("Cache-Control", "no-store")
  async read(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
  ): Promise<EntryYaml> {
    return { yaml: await this.lobby.read(viewer, id, entry) };
  }

  @Public()
  @Put("rooms/:id/entries/:entry")
  @HttpCode(204)
  replace(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
    @Body() body: unknown,
  ): Promise<void> {
    return this.lobby.replace(viewer, id, entry, parse(entryBody, body));
  }

  @Public()
  @Delete("rooms/:id/entries/:entry")
  @HttpCode(204)
  remove(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
  ): Promise<void> {
    return this.lobby.remove(viewer, id, entry);
  }

  @Public()
  @Put("rooms/:id/entries/:entry/ready")
  @HttpCode(204)
  setReady(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
    @Body() body: unknown,
  ): Promise<void> {
    const { isReady } = parse(readyBody, body);
    return this.lobby.setReady(viewer, id, entry, isReady);
  }

  @Public()
  @Put("rooms/:id/entries/:entry/password")
  @HttpCode(204)
  lock(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
    @Body() body: unknown,
  ): Promise<void> {
    return this.lobby.setPassword(
      viewer,
      id,
      entry,
      parse(slotPasswordBody, body),
    );
  }

  @Post("rooms/:id/generation")
  @HttpCode(202)
  generate(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    return this.lobby.generate(id, parse(generationBody, body ?? {}).notReady);
  }

  @Delete("rooms/:id/generation")
  @HttpCode(204)
  cancel(@Param("id") id: string): Promise<void> {
    return this.lobby.cancel(id);
  }
}
