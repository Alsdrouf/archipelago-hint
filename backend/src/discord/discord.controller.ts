import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Put,
} from "@nestjs/common";
import * as z from "zod";

import {
  DISCORD_NEWS,
  type DiscordChange,
  type DiscordResponse,
} from "../contract.js";
import { parse } from "../shared/parse.js";
import { DiscordService } from "./discord.service.js";

/** Only Discord's own, so that this can't reach other servers. */
const WEBHOOK =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/;

const changeBody: z.ZodType<DiscordChange> = z.strictObject({
  webhook: z
    .string()
    .trim()
    .max(300)
    .regex(WEBHOOK, "has to be the address of a Discord webhook")
    .optional(),
  news: z.array(z.enum(DISCORD_NEWS)).max(DISCORD_NEWS.length),
});

@Controller("discord")
export class DiscordController {
  constructor(
    @Inject(DiscordService) private readonly discord: DiscordService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  show(): Promise<DiscordResponse> {
    return this.discord.show();
  }

  @Put()
  @HttpCode(204)
  change(@Body() body: unknown): Promise<void> {
    return this.discord.change(parse(changeBody, body));
  }

  @Delete()
  @HttpCode(204)
  disconnect(): Promise<void> {
    return this.discord.disconnect();
  }
}
