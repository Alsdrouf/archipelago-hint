import {
  Body,
  Controller,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  UseGuards,
} from "@nestjs/common";
import * as z from "zod";

import { Public } from "../auth/session.guard.js";
import type { RoomTarget } from "../runner/protocol.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { parse } from "../shared/parse.js";
import { RoomsService } from "./rooms.service.js";

const port = z.number().int();
const openBody = z.strictObject({ port });
const activeBody = z.strictObject({ ports: z.array(port).min(1) });

/** Not under /api, so the website never passes anything on to it. */
@Controller("internal/rooms")
@Public()
@UseGuards(InternalGuard)
export class GatewayController {
  constructor(@Inject(RoomsService) private readonly rooms: RoomsService) {}

  @Post("open")
  @HttpCode(200)
  async open(@Body() body: unknown): Promise<RoomTarget> {
    const target: RoomTarget | null = await this.rooms.wake(
      parse(openBody, body).port,
    );
    if (!target) throw new NotFoundException();
    return target;
  }

  @Post("active")
  @HttpCode(204)
  async active(@Body() body: unknown): Promise<void> {
    await this.rooms.markActive(parse(activeBody, body).ports);
  }
}
