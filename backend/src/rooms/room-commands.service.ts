import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Kysely } from "kysely";
import * as z from "zod";

import { AuditService } from "../audit/audit.service.js";
import type { LogLine } from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { RunnerClient } from "./runner-client.js";

const LOOK_MS = 5000;
/** How far back it still looks when nothing happened, as clocks can differ. */
const MARGIN_MS = 60_000;
/** Of each room. The oldest ones make place, so that nobody can fill the disk. */
const COMMANDS_MAX = 2000;

/** What activity.py reports for a command. */
const event = z.object({
  type: z.literal("command"),
  player: z.string(),
  text: z.string(),
});

/** Writes the "!" commands of players in the log of their room. */
@Injectable()
export class RoomCommands implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Commands");
  private timer: NodeJS.Timeout | undefined;
  private isLooking = false;
  private last: Promise<void> = Promise.resolve();
  /** Up to where the events of each room were read. */
  private readonly readUntil: Map<string, string> = new Map<string, string>();

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval((): void => {
      if (this.isLooking) return;
      this.isLooking = true;
      void this.look().finally((): void => {
        this.isLooking = false;
      });
    }, LOOK_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async look(): Promise<void> {
    try {
      const room = await this.database
        .selectFrom("room")
        .select("id")
        .where("isCurrent", "=", true)
        .where("stage", "=", "game")
        .executeTakeFirst();
      if (room) await this.collect(room.id);
    } catch (error: unknown) {
      this.logger.warn(`Couldn't look for commands: ${String(error)}`);
    }
  }

  /**
   * Reads what is new. Also needed right before a room stops, as what its server
   * printed is gone then. It never fails, so that the room can always be stopped.
   */
  collect(roomId: string): Promise<void> {
    // One at a time, to not write anything down twice.
    this.last = this.last.then(async (): Promise<void> => {
      try {
        await this.read(roomId);
      } catch (error: unknown) {
        this.logger.warn(`Couldn't read commands: ${String(error)}`);
      }
    });
    return this.last;
  }

  private async read(roomId: string): Promise<void> {
    const after: string =
      this.readUntil.get(roomId) ?? (await this.findStart(roomId));
    const margin: string = new Date(Date.now() - MARGIN_MS).toISOString();
    const { lines } = await this.runner.events(roomId, after);
    const commands = lines.flatMap(({ id, text }: LogLine) => {
      try {
        return [{ at: new Date(id), ...event.parse(JSON.parse(text)) }];
      } catch {
        return []; // Other events.
      }
    });
    for (const { at, player, text } of commands.slice(-COMMANDS_MAX)) {
      await this.audit.record(
        "player",
        "player.command",
        { id: null, name: player, roomId },
        text,
        at,
      );
    }
    this.readUntil.set(
      roomId,
      lines.at(-1)?.id ?? (after > margin ? after : margin),
    );
    if (commands.length > 0) await this.forgetOldest(roomId);
  }

  /** Where it stopped before this server was started again. */
  private async findStart(roomId: string): Promise<string> {
    const { last } = await this.database
      .selectFrom("audit")
      .select((expression) => expression.fn.max("createdAt").as("last"))
      .where("roomId", "=", roomId)
      .where("action", "=", "player.command")
      .executeTakeFirstOrThrow();
    // The type doesn't say that there may be none.
    const known = last as Date | null;
    if (known) return known.toISOString();
    const { createdAt } = await this.database
      .selectFrom("room")
      .select("createdAt")
      .where("id", "=", roomId)
      .executeTakeFirstOrThrow();
    return new Date(createdAt.getTime() - MARGIN_MS).toISOString();
  }

  private async forgetOldest(roomId: string): Promise<void> {
    await this.database
      .deleteFrom("audit")
      .where("id", "in", (query) =>
        query
          .selectFrom("audit")
          .select("id")
          .where("roomId", "=", roomId)
          .where("action", "=", "player.command")
          .orderBy("id", "desc")
          .offset(COMMANDS_MAX),
      )
      .execute();
  }
}
