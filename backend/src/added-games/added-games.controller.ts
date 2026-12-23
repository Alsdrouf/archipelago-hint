import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import { Public } from "../auth/session.guard.js";
import { CurrentViewer, rememberPlayer, type Viewer } from "../auth/viewer.js";
import { CONFIG, type Config } from "../config.js";
import {
  NOTE_MAX,
  type Apworld,
  type ApworldDecision,
  type ApworldReport,
  type NewApworld,
  type Rom,
} from "../contract.js";
import { RunnerClient } from "../rooms/runner-client.js";
import { parse } from "../shared/parse.js";
import { sendFile } from "../shared/send-file.js";
import { AddedGamesService } from "./added-games.service.js";

const decisionBody: z.ZodType<ApworldDecision> = z.strictObject({
  isApproved: z.boolean(),
  note: z.string().trim().max(NOTE_MAX, "is too long").optional(),
});
const romName = z.string().min(1).max(300);

@Controller()
export class AddedGamesController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AddedGamesService) private readonly games: AddedGamesService,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Public()
  @Get("apworlds")
  @Header("Cache-Control", "no-store")
  list(@CurrentViewer() viewer: Viewer): Promise<Apworld[]> {
    return this.games.list(viewer);
  }

  /** The body is the file, as it is. It waits for the admin. */
  @Public()
  @Post("apworlds")
  async add(
    @CurrentViewer() viewer: Viewer,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<NewApworld> {
    // So that they can see what the admin decides.
    const playerId: string | null = viewer.isAdmin
      ? null
      : (viewer.playerId ??
        rememberPlayer(response, this.config.siteOrigin.startsWith("https:")));
    return { id: await this.games.add(viewer, playerId, request) };
  }

  @Get("apworlds/:id/report")
  @Header("Cache-Control", "no-store")
  report(@Param("id") id: string): Promise<ApworldReport> {
    return this.games.report(id);
  }

  @Post("apworlds/:id/decision")
  @HttpCode(204)
  decide(@Param("id") id: string, @Body() body: unknown): Promise<void> {
    return this.games.decide(id, parse(decisionBody, body));
  }

  @Public()
  @Get("apworlds/:id/file")
  async open(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const { name, file } = await this.games.open(viewer, id);
    sendFile(file, name, response);
  }

  @Public()
  @Delete("apworlds/:id")
  @HttpCode(204)
  remove(
    @CurrentViewer() viewer: Viewer,
    @Param("id") id: string,
  ): Promise<void> {
    return this.games.remove(viewer, id);
  }

  @Get("roms")
  @Header("Cache-Control", "no-store")
  async roms(): Promise<Rom[]> {
    return (await this.runner.games()).roms;
  }

  /** The body is the file. Returns the names of the ROMs that it is. */
  @Post("roms")
  @HttpCode(200)
  async addRom(
    @Query("name") name: string,
    @Req() request: Request,
  ): Promise<string[]> {
    const names: string[] = await this.runner.addRom(
      parse(romName, name),
      request,
    );
    await this.audit.record("admin", "rom.add", names.join(", "));
    return names;
  }

  @Get("roms/:id/file")
  async openRom(
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const { roms } = await this.runner.games();
    const rom: Rom | undefined = roms.find((one): boolean => one.id === id);
    if (!rom?.isPresent) throw new NotFoundException("This ROM isn't here.");
    sendFile(await this.runner.rom(id), rom.fileName, response);
  }

  @Delete("roms/:id")
  @HttpCode(204)
  async removeRom(@Param("id") id: string): Promise<void> {
    await this.runner.removeRom(id);
    await this.audit.record("admin", "rom.remove", id);
  }
}
