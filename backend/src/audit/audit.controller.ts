import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseIntPipe,
  Query,
} from "@nestjs/common";
import * as z from "zod";

import { AddedGamesService } from "../added-games/added-games.service.js";
import type { AuditResponse, AuditSubject } from "../contract.js";
import { LobbyService } from "../rooms/lobby.service.js";
import { RoomsService } from "../rooms/rooms.service.js";
import { parse } from "../shared/parse.js";
import { auditQueryParam } from "./audit-query.js";
import { AuditService } from "./audit.service.js";

const listQuery = z.object({
  query: auditQueryParam,
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

@Controller("audit")
export class AuditController {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(LobbyService) private readonly lobby: LobbyService,
    @Inject(AddedGamesService) private readonly games: AddedGamesService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Query() query: unknown): Promise<AuditResponse> {
    const { query: wanted, page } = parse(listQuery, query);
    return this.audit.list(wanted, page);
  }

  @Get("rooms/:id")
  @Header("Cache-Control", "no-store")
  listRoom(
    @Param("id") id: string,
    @Query() query: unknown,
  ): Promise<AuditResponse> {
    const { query: wanted, page } = parse(listQuery, query);
    return this.audit.list(wanted, page, id);
  }

  @Get(":id/subject")
  @Header("Cache-Control", "no-store")
  async subject(
    @Param("id", ParseIntPipe) entryId: number,
  ): Promise<AuditSubject> {
    const { table, id } = await this.audit.findSubject(entryId);
    switch (table) {
      case "room":
        return { type: "room", room: await this.rooms.summary(id) };
      case "roomEntry":
        return { type: "settings", ...(await this.lobby.describe(Number(id))) };
      case "apworld":
        return { type: "apworld", apworld: await this.games.describe(id) };
    }
  }
}
