import {
  createParamDecorator,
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
import type { Request } from "express";

import { ROLES, type Account, type Role } from "../contract.js";
import { AUTH, type Auth } from "./auth.js";
import { isRecent, SIGN_IN_AGAIN } from "./recent.js";

const IS_PUBLIC = "isPublic";
const ALLOWED_ROLES = "allowedRoles";
const NEEDS_RECENT = "needsRecentSignIn";

/** Open to everyone. Without this, a route needs an account. */
export const Public = (): CustomDecorator => SetMetadata(IS_PUBLIC, true);

/** Only for these roles. */
export const AllowRoles = (...roles: Role[]): CustomDecorator =>
  SetMetadata(ALLOWED_ROLES, roles);

/** For what someone who finds an open browser should not be able to do. */
export const NeedsRecentSignIn = (): CustomDecorator =>
  SetMetadata(NEEDS_RECENT, true);

type RequestWithAccount = Request & { account?: Account };

/** The account that sent the request. */
export const CurrentAccount: () => ParameterDecorator = createParamDecorator(
  (_: unknown, context: ExecutionContext): Account => {
    const { account }: RequestWithAccount = context
      .switchToHttp()
      .getRequest<RequestWithAccount>();
    if (!account) throw new UnauthorizedException();
    return account;
  },
);

type AuthUser = Auth["$Infer"]["Session"]["user"];

export function toAccount(user: AuthUser): Account {
  return {
    id: user.id,
    username: user.displayUsername ?? user.name,
    // Anything unexpected in the database gets the fewest rights.
    role: ROLES.find((role: Role): boolean => role === user.role) ?? "user",
  };
}

/** Runs for every route, so that a forgotten decorator locks rather than opens it. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (
      this.reflector.getAllAndOverride<true | undefined>(IS_PUBLIC, targets)
    ) {
      return true;
    }
    const request: RequestWithAccount = context
      .switchToHttp()
      .getRequest<RequestWithAccount>();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session) throw new UnauthorizedException("Sign in first.");

    const account: Account = toAccount(session.user);
    const roles: Role[] | undefined = this.reflector.getAllAndOverride<
      Role[] | undefined
    >(ALLOWED_ROLES, targets);
    if (roles && !roles.includes(account.role)) {
      throw new ForbiddenException("Your account isn't allowed to do this.");
    }
    if (
      this.reflector.getAllAndOverride<true | undefined>(
        NEEDS_RECENT,
        targets,
      ) &&
      !isRecent(session.session.createdAt)
    ) {
      throw new ForbiddenException(SIGN_IN_AGAIN);
    }
    request.account = account;
    return true;
  }
}
