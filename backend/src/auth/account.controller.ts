import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Req,
  Res,
} from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";

import { AddedGamesService } from "../added-games/added-games.service.js";
import { CONFIG, type Config } from "../config.js";
import type { AccountResponse, SignInMethods } from "../contract.js";
import { AUTH, type Auth } from "./auth.js";
import { NeedsRecentSignIn, Public } from "./session.guard.js";
import { SignInMethodsService } from "./sign-in-methods.service.js";

@Controller("account")
export class AccountController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AddedGamesService) private readonly games: AddedGamesService,
    @Inject(SignInMethodsService)
    private readonly methods: SignInMethodsService,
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
    const { hasPasskeys, rooms } = this.config;
    const isAdmin: boolean = session !== null;
    return {
      isAdmin,
      room: rooms.address,
      hasPasskeys,
      waitingGames: isAdmin ? await this.games.countWaiting() : 0,
    };
  }

  @Get("sign-in-methods")
  @Header("Cache-Control", "no-store")
  list(): Promise<SignInMethods> {
    return this.methods.list();
  }

  @Delete("passkeys/:passkey")
  @NeedsRecentSignIn()
  @HttpCode(204)
  removePasskey(@Param("passkey") passkey: string): Promise<void> {
    return this.methods.removePasskey(passkey);
  }
}
