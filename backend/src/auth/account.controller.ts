import { Controller, Get, Header, Inject, Req, Res } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";

import { CONFIG, type Config } from "../config.js";
import type { AccountResponse } from "../contract.js";
import { AUTH, type Auth } from "./auth.js";
import { Public, toAccount } from "./session.guard.js";

@Controller("account")
export class AccountController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(CONFIG) private readonly config: Config,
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
    return {
      account: session ? toAccount(session.user) : null,
      rooms: this.config.rooms.addresses,
    };
  }
}
