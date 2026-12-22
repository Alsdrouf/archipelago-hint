import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
  UseGuards,
} from "@nestjs/common";

import type { EntryYaml } from "../contract.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { Games } from "./games.js";
import type { CatalogGame } from "./protocol.js";

/** The games that can be generated. */
@Controller("games")
@UseGuards(InternalGuard)
export class GamesController {
  constructor(@Inject(Games) private readonly games: Games) {}

  @Get()
  list(): Promise<CatalogGame[]> {
    return this.games.list();
  }

  @Get("template")
  async template(@Query("name") name: string): Promise<EntryYaml> {
    const yaml: string | null = await this.games.template(name);
    if (yaml === null) throw new NotFoundException("There is no such game.");
    return { yaml };
  }
}
