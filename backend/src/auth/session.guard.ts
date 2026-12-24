import {
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type CustomDecorator,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { fromNodeHeaders } from "better-auth/node";

import { AUTH, type Auth } from "./auth.js";
import { isRecent, SIGN_IN_AGAIN } from "./recent.js";
import { CLIENT_ADDRESS_HEADER } from "./request-rules.js";
import { readPlayerId, readRoomKey, type RequestWithViewer } from "./viewer.js";

const IS_PUBLIC = "isPublic";
const NEEDS_RECENT = "needsRecentSignIn";

/** Open to everyone. Without this, a route is only for the admin. */
export const Public = (): CustomDecorator => SetMetadata(IS_PUBLIC, true);

/** For what someone who finds an open browser should not be able to do. */
export const NeedsRecentSignIn = (): CustomDecorator =>
  SetMetadata(NEEDS_RECENT, true);

/** Runs for every route, so that a forgotten decorator locks rather than opens it. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  private has(name: string, context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<true | undefined>(name, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request: RequestWithViewer = context
      .switchToHttp()
      .getRequest<RequestWithViewer>();
    // The admin's is the only account that there is.
    const session =
      request.headers.cookie === undefined
        ? null
        : await this.auth.api.getSession({
            headers: fromNodeHeaders(request.headers),
          });
    request.viewer = {
      isAdmin: session !== null,
      playerId: readPlayerId(request),
      roomKey: readRoomKey(request),
      address: request.header(CLIENT_ADDRESS_HEADER) ?? "",
    };
    if (this.has(IS_PUBLIC, context)) return true;
    if (!session)
      throw new UnauthorizedException("Only the admin can do this.");
    if (
      this.has(NEEDS_RECENT, context) &&
      !isRecent(session.session.createdAt)
    ) {
      throw new ForbiddenException(SIGN_IN_AGAIN);
    }
    return true;
  }
}
