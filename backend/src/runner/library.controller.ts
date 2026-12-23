import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UseFilters,
  UseGuards,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as z from "zod";

import type { EntryYaml } from "../contract.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { parse } from "../shared/parse.js";
import { pipeTo } from "../shared/pipe-to.js";
import { Library } from "./library.js";
import {
  roomId,
  type ApworldInfo,
  type Catalog,
  type CatalogGame,
} from "./protocol.js";
import { QueueFullError } from "./queue.js";
import { Uploads } from "./uploads.js";

const moduleName = z.string().regex(/^[a-z]\w*$/);
const romId = z.string().regex(/^\w+\.\w+$/);

@Catch(QueueFullError)
class BusyFilter implements ExceptionFilter<QueueFullError> {
  catch(_: QueueFullError, host: ArgumentsHost): void {
    const busy: ServiceUnavailableException = new ServiceUnavailableException(
      "Another change to the games is still going on. Try again in a minute.",
    );
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(busy.getStatus())
      .json(busy.getResponse());
  }
}

/** The games that can be generated, and what was added to them. */
@Controller()
@UseGuards(InternalGuard)
@UseFilters(BusyFilter)
export class LibraryController {
  constructor(
    @Inject(Library) private readonly library: Library,
    @Inject(Uploads) private readonly uploads: Uploads,
  ) {}

  @Get("games")
  async list(): Promise<Catalog> {
    const { games, roms, failures } = await this.library.current();
    return { games, roms, failures };
  }

  @Get("games/template")
  async template(@Query("name") name: string): Promise<EntryYaml> {
    const yaml: string | null = await this.library.readGameFile(name, "yaml");
    if (yaml === null) throw new NotFoundException("There is no such game.");
    return { yaml };
  }

  @Get("games/form")
  async form(
    @Query("name") name: string,
    @Res() response: Response,
  ): Promise<void> {
    const form: string | null = await this.library.readGameFile(name, "json");
    if (form === null) throw new NotFoundException("There is no such game.");
    response.type("json").send(form);
  }

  // Added games

  @Put("uploads/:id")
  upload(
    @Param("id") id: string,
    @Req() request: Request,
  ): Promise<ApworldInfo> {
    return this.uploads.addWorld(parse(roomId, id), request);
  }

  @Get("uploads/:id")
  async readUpload(
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.uploads.open(parse(roomId, id));
    if (!file) throw new NotFoundException("This file no longer exists.");
    pipeTo(response.type("application/octet-stream"), file.stream);
  }

  @Delete("uploads/:id")
  @HttpCode(204)
  async removeUpload(@Param("id") id: string): Promise<void> {
    await this.uploads.remove(parse(roomId, id));
  }

  /** Runs it for the first time, in a container. Fails when that doesn't work. */
  @Put("worlds/:module")
  async approve(
    @Param("module") module: string,
    @Query("upload") upload: string,
  ): Promise<CatalogGame[]> {
    const id: string = parse(roomId, upload);
    const games: CatalogGame[] = await this.library.addWorld(
      parse(moduleName, module),
      this.uploads.path(id),
    );
    await this.uploads.remove(id);
    return games;
  }

  @Get("worlds/:module")
  async readWorld(
    @Param("module") module: string,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.library.openWorld(parse(moduleName, module));
    pipeTo(response.type("application/octet-stream"), file.createReadStream());
  }

  @Delete("worlds/:module")
  @HttpCode(204)
  async removeWorld(@Param("module") module: string): Promise<void> {
    await this.library.removeWorld(parse(moduleName, module));
  }

  // ROMs. The API only gives them back to the admin.

  @Post("roms")
  addRom(
    @Query("name") name: string,
    @Req() request: Request,
  ): Promise<string[]> {
    return this.uploads.addRom(parse(z.string().max(300), name), request);
  }

  @Get("roms/:id")
  async readRom(
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.library.openRom(parse(romId, id));
    if (!file) throw new NotFoundException("This ROM isn't here.");
    pipeTo(response.type("application/octet-stream"), file.createReadStream());
  }

  @Delete("roms/:id")
  @HttpCode(204)
  async removeRom(@Param("id") id: string): Promise<void> {
    await this.library.removeRom(parse(romId, id));
  }
}
