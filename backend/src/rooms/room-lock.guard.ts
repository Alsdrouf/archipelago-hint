import {
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type CustomDecorator,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import type { RequestWithViewer } from "../auth/viewer.js";
import { RoomsService } from "./rooms.service.js";

const IS_UNLOCKED = "isUnlocked";

/** Says nothing about a room, or checks its password itself. */
export const WithoutRoomPassword = (): CustomDecorator =>
  SetMetadata(IS_UNLOCKED, true);

/**
 * When the room has a password, visitors get nothing about it before they enter that.
 * It is for whole controllers, so that a forgotten decorator locks rather than opens.
 */
@Injectable()
export class RoomLockGuard implements CanActivate {
  constructor(
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.get<true | undefined>(IS_UNLOCKED, context.getHandler())
    ) {
      return true;
    }
    const { viewer } = context.switchToHttp().getRequest<RequestWithViewer>();
    if (!viewer || (await this.rooms.isLocked(viewer))) {
      throw new ForbiddenException("Enter the password of the room first.");
    }
    return true;
  }
}
