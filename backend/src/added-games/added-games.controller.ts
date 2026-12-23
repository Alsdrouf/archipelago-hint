import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as z from "zod";

import { AllowRoles, CurrentAccount } from "../auth/session.guard.js";
import {
  NOTE_MAX,
  type Account,
  type Apworld,
  type ApworldDecision,
  type Rom,
} from "../contract.js";
import { RunnerClient } from "../rooms/runner-client.js";
import { parse } from "../shared/parse.js";
import { sendFile } from "../shared/send-file.js";
import { AddedGamesService } from "./added-games.service.js";

const decisionBody: z.ZodType<ApworldDecision> = z.strictObject({
  isApproved: z.boolean(),
  note: z.string().trim().max(NOTE_MAX).optional(),
});
const romName = z.string().min(1).max(300);

@Controller()
export class AddedGamesController {
  constructor(
    @Inject(AddedGamesService) private readonly games: AddedGamesService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
  ) {}

  @Get("apworlds")
  @Header("Cache-Control", "no-store")
  list(@CurrentAccount() account: Account): Promise<Apworld[]> {
    return this.games.list(account);
  }

  /** The body is the file, as it is. */
  @Post("apworlds")
  @HttpCode(204)
  add(
    @CurrentAccount() account: Account,
    @Req() request: Request,
  ): Promise<void> {
    return this.games.add(account, request);
  }

  @Get("apworlds/:id/file")
  async open(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const { name, file } = await this.games.open(account, id);
    sendFile(file, name, response);
  }

  @Post("apworlds/:id/decision")
  @AllowRoles("admin")
  @HttpCode(204)
  decide(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    return this.games.decide(id, parse(decisionBody, body));
  }

  @Delete("apworlds/:id")
  @HttpCode(204)
  remove(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.games.remove(account, id);
  }

  @Get("roms")
  @AllowRoles("admin")
  @Header("Cache-Control", "no-store")
  async roms(): Promise<Rom[]> {
    return (await this.runner.games()).roms;
  }

  /** The body is the file. Returns the names of the ROMs that it is. */
  @Post("roms")
  @AllowRoles("admin")
  @HttpCode(200)
  addRom(
    @Query("name") name: string,
    @Req() request: Request,
  ): Promise<string[]> {
    return this.runner.addRom(parse(romName, name), request);
  }

  @Delete("roms/:id")
  @AllowRoles("admin")
  @HttpCode(204)
  removeRom(@Param("id") id: string): Promise<void> {
    return this.runner.removeRom(id);
  }
}
