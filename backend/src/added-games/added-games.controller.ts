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

import { AuditService } from "../audit/audit.service.js";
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
    @Inject(AuditService) private readonly audit: AuditService,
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
  decide(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.games.decide(account, id, parse(decisionBody, body));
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
  async addRom(
    @CurrentAccount() account: Account,
    @Query("name") name: string,
    @Req() request: Request,
  ): Promise<string[]> {
    const names: string[] = await this.runner.addRom(
      parse(romName, name),
      request,
    );
    await this.audit.record(account, "rom.add", names.join(", "));
    return names;
  }

  @Delete("roms/:id")
  @AllowRoles("admin")
  @HttpCode(204)
  async removeRom(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    await this.runner.removeRom(id);
    await this.audit.record(account, "rom.remove", id);
  }
}
