import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Put,
  Req,
  Res,
} from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import { CONFIG, type Config } from "../config.js";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  SIGN_IN_PROVIDERS,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
  type Account,
  type AccountResponse,
  type SignInMethods,
} from "../contract.js";
import { parse } from "../shared/parse.js";
import { AUTH, configuredProviders, type Auth } from "./auth.js";
import {
  CurrentAccount,
  NeedsRecentSignIn,
  Public,
  toAccount,
} from "./session.guard.js";
import { SignInMethodsService } from "./sign-in-methods.service.js";

const usernameBody = z.strictObject({
  username: z
    .string()
    .min(USERNAME_MIN)
    .max(USERNAME_MAX)
    .regex(USERNAME_PATTERN),
});
const passwordBody = z.strictObject({
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});

@Controller("account")
export class AccountController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(SignInMethodsService)
    private readonly methods: SignInMethodsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Who is signed in. Also keeps a session that is in use from ending. */
  @Public()
  @Get()
  @Header("Cache-Control", "no-store")
  async get(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccountResponse> {
    const { headers, response: session } = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
      returnHeaders: true,
    });
    const cookies: string[] = headers.getSetCookie();
    if (cookies.length > 0) response.setHeader("Set-Cookie", cookies);
    const { signIn, rooms } = this.config;
    return {
      account: session ? toAccount(session.user) : null,
      rooms: rooms.addresses,
      signIn: {
        providers: configuredProviders(signIn),
        hasPasskeys: signIn.hasPasskeys,
      },
    };
  }

  @Get("sign-in-methods")
  @Header("Cache-Control", "no-store")
  list(@CurrentAccount() { id }: Account): Promise<SignInMethods> {
    return this.methods.list(id);
  }

  @Put("username")
  @HttpCode(204)
  async rename(
    @CurrentAccount() account: Account,
    @Body() body: unknown,
  ): Promise<void> {
    const { username } = parse(usernameBody, body);
    await this.methods.rename(account.id, username);
    if (username === account.username) return;
    await this.audit.record(
      { username },
      "account.rename",
      username,
      `Was ${account.username}`,
    );
  }

  @Put("password")
  @NeedsRecentSignIn()
  @HttpCode(204)
  setPassword(
    @CurrentAccount() { id }: Account,
    @Body() body: unknown,
  ): Promise<void> {
    return this.methods.setFirstPassword(
      id,
      parse(passwordBody, body).password,
    );
  }

  @Delete("providers/:provider")
  @NeedsRecentSignIn()
  @HttpCode(204)
  removeProvider(
    @CurrentAccount() { id }: Account,
    @Param("provider") provider: string,
  ): Promise<void> {
    return this.methods.removeProvider(
      id,
      parse(z.enum(SIGN_IN_PROVIDERS), provider),
    );
  }

  @Delete("passkeys/:passkey")
  @NeedsRecentSignIn()
  @HttpCode(204)
  removePasskey(
    @CurrentAccount() { id }: Account,
    @Param("passkey") passkey: string,
  ): Promise<void> {
    return this.methods.removePasskey(id, passkey);
  }
}
