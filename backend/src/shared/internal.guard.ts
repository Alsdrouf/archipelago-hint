import { timingSafeEqual } from "node:crypto";

import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { Request } from "express";

/** What the API, the runner and the gateway know each other by. */
export const INTERNAL_SECRET = Symbol("INTERNAL_SECRET");

export const internalHeaders = (secret: string): Record<string, string> => ({
  authorization: `Bearer ${secret}`,
});

/** Only for this website's own servers. */
@Injectable()
export class InternalGuard implements CanActivate {
  constructor(@Inject(INTERNAL_SECRET) private readonly secret: string) {}

  canActivate(context: ExecutionContext): boolean {
    const given: Buffer = Buffer.from(
      context.switchToHttp().getRequest<Request>().get("authorization") ?? "",
    );
    const expected: Buffer = Buffer.from(`Bearer ${this.secret}`);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
