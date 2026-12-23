import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnprocessableEntityException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Kysely, Selectable } from "kysely";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import {
  APP_NAME,
  type DiscordChange,
  type DiscordNews,
  type DiscordResponse,
  type LogLine,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { RunnerClient } from "../rooms/runner-client.js";

const LOOK_MS = 5000;
const SEND_TIMEOUT_MS = 10_000;
/** What Discord allows in one message. */
const MESSAGE_MAX = 2000;
/** More than this at once is only counted. */
const LINES_MAX = 15;

const found = {
  item: z.string(),
  location: z.string(),
  finder: z.string(),
  receiver: z.string(),
};
/** What activity.py reports. */
const event = z.discriminatedUnion("type", [
  z.object({ type: z.literal("goal"), player: z.string(), game: z.string() }),
  z.object({ type: z.literal("end") }),
  z.object({ type: z.literal("item"), ...found }),
  z.object({ type: z.literal("hint"), ...found }),
]);
export type RoomEvent = z.infer<typeof event>;

const NEWS: Record<RoomEvent["type"], DiscordNews> = {
  goal: "goals",
  end: "goals",
  item: "items",
  hint: "hints",
};

/** Names come from players, so they must not format anything or make links. */
function plain(text: string): string {
  return text.replace(/[\\`*_~|<>[\]()#:@-]/g, "\\$&");
}

function describe(news: RoomEvent): string {
  switch (news.type) {
    case "goal":
      return `🏆 **${plain(news.player)}** reached the goal of ${plain(news.game)}!`;
    case "end":
      return "🎉 Everyone has reached their goal!";
    case "item": {
      const { item, location, finder, receiver } = news;
      const what = `**${plain(item)}**`;
      return finder === receiver
        ? `📦 ${plain(finder)} found their ${what} (${plain(location)})`
        : `📦 ${plain(finder)} found ${what} for ${plain(receiver)} (${plain(location)})`;
    }
    case "hint":
      return `💡 The **${plain(news.item)}** of ${plain(news.receiver)} is at ${plain(news.location)} in the world of ${plain(news.finder)}`;
  }
}

/** One message about everything, or null when there is nothing to say. */
export function writeMessage(
  events: readonly RoomEvent[],
  wanted: readonly DiscordNews[],
): string | null {
  const lines: string[] = events
    .filter(({ type }): boolean => wanted.includes(NEWS[type]))
    .map(describe);
  if (lines.length === 0) return null;
  const shown: string[] = [];
  let size = 0;
  for (const line of lines) {
    size += line.length + 1;
    // Leaves space for the last line.
    if (shown.length === LINES_MAX || size > MESSAGE_MAX - 50) break;
    shown.push(line);
  }
  const more: number = lines.length - shown.length;
  if (more > 0) shown.push(`… and ${String(more)} more`);
  return shown.join("\n");
}

/** Tells a Discord channel what happens in the room. */
@Injectable()
export class DiscordService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Discord");
  private timer: NodeJS.Timeout | undefined;
  private isClosing = false;
  /** Up to where the room's events were read. */
  private after: string = new Date().toISOString();
  private waitUntil = 0;

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.lookLater();
  }

  onApplicationShutdown(): void {
    this.isClosing = true;
    clearTimeout(this.timer);
  }

  private lookLater(): void {
    if (this.isClosing) return;
    this.timer = setTimeout((): void => {
      this.look()
        .catch((error: unknown): void =>
          this.logger.warn(`Couldn't tell Discord: ${String(error)}`),
        )
        .finally((): void => this.lookLater());
    }, LOOK_MS);
  }

  private find(): Promise<Selectable<Database["discord"]> | undefined> {
    return this.database.selectFrom("discord").selectAll().executeTakeFirst();
  }

  private async look(): Promise<void> {
    if (Date.now() < this.waitUntil) return;
    const discord = await this.find();
    if (!discord) return;
    const room = await this.database
      .selectFrom("room")
      .select("id")
      .where("isCurrent", "=", true)
      .where("stage", "=", "game")
      .executeTakeFirst();
    if (!room) return;
    const { lines } = await this.runner.events(room.id, this.after);
    const last: LogLine | undefined = lines.at(-1);
    if (!last) return;
    const events: RoomEvent[] = lines.flatMap(({ text }): RoomEvent[] => {
      try {
        return [event.parse(JSON.parse(text))];
      } catch {
        return [];
      }
    });
    const message: string | null = writeMessage(events, discord.news);
    if (message !== null) {
      const status: number = await this.post(discord.webhook, message);
      // Tries the same again later. Other answers won't get better.
      if (status === 429 || status >= 500) return;
      if (status >= 400) {
        this.logger.error(
          `Discord refused a message with status ${String(status)}. Check the webhook.`,
        );
      }
    }
    this.after = last.id;
  }

  /** Returns the HTTP status. */
  private async post(webhook: string, content: string): Promise<number> {
    let response: Response;
    try {
      response = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Without mentions, as anyone can call their player "@everyone".
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        redirect: "error",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      // The error would have the address in it.
      return 503;
    }
    await response.body?.cancel();
    const pause = Number(response.headers.get("retry-after"));
    if (response.status === 429) {
      this.waitUntil = Date.now() + (pause > 0 ? pause : 60) * 1000;
    }
    return response.status;
  }

  async show(): Promise<DiscordResponse> {
    const discord = await this.find();
    return {
      isConnected: discord !== undefined,
      news: discord?.news ?? ["goals", "hints", "items"],
    };
  }

  /** A new address first gets a message, to know that it works. */
  async change({ webhook, news }: DiscordChange): Promise<void> {
    const old = await this.find();
    const address: string | undefined = webhook ?? old?.webhook;
    if (address === undefined) {
      throw new ConflictException("Enter the address of a webhook first.");
    }
    if (webhook !== undefined) {
      const status: number = await this.post(
        webhook,
        `${APP_NAME} is connected to this channel.`,
      );
      if (status >= 400) {
        throw new UnprocessableEntityException(
          status === 503
            ? "Discord can't be reached. Try again."
            : "Discord doesn't know this webhook. Copy its address again.",
        );
      }
    }
    // Only what happens from now on.
    if (!old) this.after = new Date().toISOString();
    const values = { webhook: address, news: JSON.stringify(news) };
    await this.database
      .insertInto("discord")
      .values(values)
      .onConflict((conflict) => conflict.column("id").doUpdateSet(values))
      .execute();
    await this.audit.record(
      "admin",
      "room.discord",
      "Discord",
      news.join(", ") || null,
    );
  }

  async disconnect(): Promise<void> {
    await this.database.deleteFrom("discord").execute();
    await this.audit.record("admin", "room.discord", "Discord", "Disconnected");
  }
}
