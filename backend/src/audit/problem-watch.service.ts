import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { Kysely } from "kysely";

import { DATABASE, type Database } from "../database/database.js";
import { RunnerClient } from "../rooms/runner-client.js";
import { AuditService } from "./audit.service.js";
import { hidePasswords } from "./hide-passwords.js";

/** Less than a crashed room stays before someone who connects starts it again. */
const LOOK_MS = 20_000;

/** Writes down what goes wrong where the rooms run. */
@Injectable()
export class ProblemWatch implements OnModuleInit, OnApplicationShutdown {
  private readonly logger: Logger = new Logger("Watch");
  private timer: NodeJS.Timeout | undefined;
  private isLooking = false;

  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(RunnerClient) private readonly runner: RunnerClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval((): void => {
      if (this.isLooking) return;
      this.isLooking = true;
      this.look()
        // When it can't be reached, that was already written down.
        .catch((error: unknown): void => this.logger.warn(String(error)))
        .finally((): void => {
          this.isLooking = false;
        });
    }, LOOK_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async look(): Promise<void> {
    for (const { source, problem } of await this.runner.takeProblems()) {
      await this.audit.count("website", "website.error", source, problem);
    }
    for (const { roomId, crash } of await this.runner.list()) {
      if (crash) {
        await this.recordCrash(
          roomId,
          new Date(crash.at),
          crash.isOutOfMemory ? "Out of memory" : await this.lastLine(roomId),
        );
      }
    }
  }

  /** Usually the error, when Archipelago ends by itself. */
  private async lastLine(id: string): Promise<string | null> {
    const { lines } = await this.runner.log(id, "");
    const last: string | undefined = lines
      .map(({ text }): string => text.trim())
      .findLast((text: string): boolean => text !== "");
    return last === undefined ? null : hidePasswords(last);
  }

  private async recordCrash(
    id: string,
    crashedAt: Date,
    reason: string | null,
  ): Promise<void> {
    const room = await this.database
      .selectFrom("room")
      .select("name")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!room) return;
    // A crashed room stays for a while, also when this starts again.
    const known = await this.database
      .selectFrom("audit")
      .select("id")
      .where("action", "=", "room.crash")
      .where("target", "=", room.name)
      .where("createdAt", "=", crashedAt)
      .executeTakeFirst();
    if (known) return;
    await this.audit.record(
      "website",
      "room.crash",
      { id, name: room.name },
      reason,
      crashedAt,
    );
  }
}
