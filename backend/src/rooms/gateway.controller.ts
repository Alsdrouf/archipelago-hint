import {
  Controller,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  UseGuards,
} from "@nestjs/common";

import { Public } from "../auth/session.guard.js";
import type { RoomTarget } from "../runner/protocol.js";
import { InternalGuard } from "../shared/internal.guard.js";
import { RoomsService } from "./rooms.service.js";

/** Not under /api, so the website never passes anything on to it. */
@Controller("internal/room")
@Public()
@UseGuards(InternalGuard)
export class GatewayController {
  constructor(@Inject(RoomsService) private readonly rooms: RoomsService) {}

  @Post("open")
  @HttpCode(200)
  async open(): Promise<RoomTarget> {
    const target: RoomTarget | null = await this.rooms.wake();
    if (!target) throw new NotFoundException();
    return target;
  }

  @Post("active")
  @HttpCode(204)
  async active(): Promise<void> {
    await this.rooms.markActive();
  }
}
