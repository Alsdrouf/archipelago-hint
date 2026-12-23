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
} from "@nestjs/common";
import * as z from "zod";

import { AllowRoles, CurrentAccount } from "../auth/session.guard.js";
import {
  YAML_MAX,
  type Account,
  type EntryYaml,
  type GameChoice,
  type GameForm,
  type NewLobby,
  type ReadyChange,
} from "../contract.js";
import { parse } from "../shared/parse.js";
import { LobbyService } from "./lobby.service.js";
import { gamesPerPlayer, roomName } from "./room-fields.js";
import { RunnerClient } from "./runner-client.js";

const lobbyBody: z.ZodType<NewLobby> = z.strictObject({
  name: roomName,
  gamesPerPlayer,
});
const yamlBody: z.ZodType<EntryYaml> = z.strictObject({
  yaml: z.string().min(1).max(YAML_MAX, "is too long"),
});
const readyBody: z.ZodType<ReadyChange> = z.strictObject({
  isReady: z.boolean(),
});

@Controller()
export class LobbyController {
  constructor(
    @Inject(LobbyService) private readonly lobby: LobbyService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
  ) {}

  @Get("games")
  games(): Promise<GameChoice[]> {
    return this.lobby.listGames();
  }

  @Get("games/template")
  template(@Query("name") name: string): Promise<EntryYaml> {
    return this.runner.template(parse(z.string(), name));
  }

  @Get("games/form")
  form(@Query("name") name: string): Promise<GameForm> {
    return this.runner.form(parse(z.string(), name));
  }

  @Post("rooms/lobby")
  @AllowRoles("moderator", "admin")
  async create(
    @CurrentAccount() account: Account,
    @Body() body: unknown,
  ): Promise<{ id: string }> {
    return { id: await this.lobby.create(account, parse(lobbyBody, body)) };
  }

  @Post("rooms/:id/entries")
  @HttpCode(204)
  add(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.lobby.add(account, id, parse(yamlBody, body).yaml);
  }

  @Get("rooms/:id/entries/:entry")
  @Header("Cache-Control", "no-store")
  async read(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
  ): Promise<EntryYaml> {
    return { yaml: await this.lobby.read(account, id, entry) };
  }

  @Put("rooms/:id/entries/:entry")
  @HttpCode(204)
  replace(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
    @Body() body: unknown,
  ): Promise<void> {
    return this.lobby.replace(account, id, entry, parse(yamlBody, body).yaml);
  }

  @Delete("rooms/:id/entries/:entry")
  @HttpCode(204)
  remove(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Param("entry", ParseIntPipe) entry: number,
  ): Promise<void> {
    return this.lobby.remove(account, id, entry);
  }

  @Put("rooms/:id/ready")
  @HttpCode(204)
  setReady(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.lobby.setReady(account, id, parse(readyBody, body).isReady);
  }

  @Post("rooms/:id/generation")
  @HttpCode(202)
  generate(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.lobby.generate(account, id);
  }

  @Delete("rooms/:id/generation")
  @HttpCode(204)
  cancel(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.lobby.cancel(account, id);
  }
}
