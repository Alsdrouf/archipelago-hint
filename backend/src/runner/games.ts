import { randomInt } from "node:crypto";
import type { Readable } from "node:stream";

import {
  Logger,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from "@nestjs/common";
import * as z from "zod";

import {
  gameInfo,
  type CheckedEntry,
  type GameInfo,
  type Generation,
} from "./protocol.js";
import { readAnswer } from "./answer.js";
import type { RunnerConfig } from "./config.js";
import type { Library } from "./library.js";
import { Queue } from "./queue.js";
import type { Mount, RoomContainers } from "./room-containers.js";
import { FileTooLargeError, type RoomFiles } from "./room-files.js";

/** The settings and the seed of a game that was made here. */
export const RULES_FOLDER = "rules";
export const SEED_FILE = "seed";

const CHECK_TIMEOUT_MS = 60_000;
const GENERATE_TIMEOUT_MS: number = 20 * 60_000;
/** How much of the generator's log is kept, in characters. */
const LOG_MAX = 20_000;
const checked = z.object({
  entries: z.array(
    z.object({ name: z.string(), game: z.string(), yaml: z.string() }),
  ),
});

type Job = {
  status: Generation;
  isCancelled: boolean;
  /** Settles when it no longer touches the room's files. */
  end: Promise<void>;
};

/** Reads and makes games, each time in a container of its own. */
export class Games {
  private readonly logger: Logger = new Logger("Games");
  private readonly checks: Queue = new Queue(2, 20);
  /** One at a time, as large games need a lot of memory. */
  private readonly generations: Queue = new Queue(1, 50);
  private readonly jobs: Map<string, Job> = new Map<string, Job>();
  private checkCount = 0;

  constructor(
    private readonly config: RunnerConfig,
    private readonly files: RoomFiles,
    private readonly containers: RoomContainers,
    private readonly library: Library,
  ) {}

  /** Puts a generated game in place, and reads it. */
  async add(id: string, address: string, game: Readable): Promise<GameInfo> {
    try {
      await this.files.create(id, game);
      const { game: info } = readAnswer(
        await this.containers.readGame(id, address),
        z.object({ game: gameInfo }),
        "This game is too large to be read.",
      );
      await this.files.seal(id);
      return info;
    } catch (error: unknown) {
      await this.files.removeGame(id);
      if (error instanceof FileTooLargeError) {
        throw new PayloadTooLargeException("This file is too large.");
      }
      throw error;
    }
  }

  check(id: string, yaml: string): Promise<CheckedEntry[]> {
    this.checkCount += 1;
    const folder = `check-${String(this.checkCount)}`;
    return this.checks.run(async (): Promise<CheckedEntry[]> => {
      try {
        await this.files.makeFolder(id, folder, false);
        await this.files.writeText(id, folder, "new.yaml", yaml);
        const output: string = await this.library.use(
          ["catalog", "worlds"],
          (mounts: Mount[]): Promise<string> =>
            this.containers.runOnce({
              name: `${id}-${folder}`,
              image: this.config.generatorImage,
              command: ["python", "generator.py", "check"],
              mounts: [
                {
                  target: "/players",
                  subpath: `${id}/${folder}`,
                  readOnly: true,
                },
                ...mounts,
              ],
              memoryMb: Math.min(1024, this.config.generatorMemoryMb),
              timeoutMs: CHECK_TIMEOUT_MS,
            }),
        );
        return readAnswer(output, checked, "These settings are too large.")
          .entries;
      } finally {
        await this.files.remove(id, folder);
        // The room could be deleted by now.
        await this.files.removeIfEmpty(id);
      }
    });
  }

  status(id: string): Generation | null {
    return this.jobs.get(id)?.status ?? null;
  }

  /** Starts to make a game. The players get their slots in this order. */
  generate(id: string, address: string, players: string[]): void {
    if (this.jobs.has(id)) return;
    const job: Job = {
      status: { state: "waiting" },
      isCancelled: false,
      end: Promise.resolve(),
    };
    this.jobs.set(id, job);
    let log = "";
    job.end = this.generations
      .run(async (): Promise<void> => {
        if (job.isCancelled) return;
        job.status = { state: "running" };
        // Kept, to make the same game again. See reachable.ts.
        await this.files.makeFolder(id, RULES_FOLDER, false);
        await this.files.makeFolder(id, `${RULES_FOLDER}/players`, false);
        await this.files.makeFolder(id, "output", true);
        for (const [index, yaml] of players.entries()) {
          // Archipelago sorts them by name.
          const name = `${String(index + 1).padStart(4, "0")}.yaml`;
          await this.files.writeText(id, `${RULES_FOLDER}/players`, name, yaml);
        }
        // Stopping it before the container exists wouldn't do anything.
        if (this.isCancelled(job)) return;
        const output: string = await this.library.use(
          ["catalog", "worlds", "roms"],
          (mounts: Mount[]): Promise<string> =>
            this.containers.runOnce({
              name: `${id}-generate`,
              image: this.config.generatorImage,
              command: [
                "python",
                "generator.py",
                "generate",
                String(randomInt(2 ** 47)),
              ],
              mounts: [
                {
                  target: "/players",
                  subpath: `${id}/${RULES_FOLDER}/players`,
                  readOnly: true,
                },
                { target: "/output", subpath: `${id}/output`, readOnly: false },
                ...mounts,
              ],
              memoryMb: this.config.generatorMemoryMb,
              timeoutMs: GENERATE_TIMEOUT_MS,
            }),
        );
        if (this.isCancelled(job)) return;
        log = output.trim().split("\n").slice(0, -1).join("\n").slice(-LOG_MAX);
        const { file, seed } = readAnswer(
          output,
          z.object({
            file: z.string().regex(/^[\w.-]+\.zip$/),
            seed: z.string().regex(/^\d+$/),
          }),
          "Archipelago was stopped, as this game needs too much memory or time.",
        );
        const made = await this.files.openFile(id, "output", file);
        if (!made) throw new Error(`${file} is missing.`);
        const game: GameInfo = await this.add(id, address, made.stream);
        await this.files.writeText(id, RULES_FOLDER, SEED_FILE, seed);
        job.status = { state: "done", game };
      })
      .catch(async (error: unknown): Promise<void> => {
        await this.files.remove(id, RULES_FOLDER);
        const isKnown: boolean =
          error instanceof UnprocessableEntityException ||
          error instanceof PayloadTooLargeException;
        if (!isKnown) {
          this.logger.error(`Couldn't generate ${id}: ${String(error)}`);
        }
        job.status = {
          state: "failed",
          problem:
            isKnown && error instanceof Error
              ? error.message
              : "Something went wrong. Try again.",
          log,
        };
      })
      .finally(async (): Promise<void> => {
        await this.files.remove(id, "output");
      });
  }

  private isCancelled(job: Job): boolean {
    return job.isCancelled;
  }

  /** Stops making a game, or forgets the one that was made. */
  async forget(id: string): Promise<void> {
    const job: Job | undefined = this.jobs.get(id);
    if (!job) return;
    job.isCancelled = true;
    // One that still waits ends by itself when it is its turn.
    if (job.status.state === "running") {
      const name = `${id}-generate`;
      // Again and again, as the container may only be about to start.
      const timer: NodeJS.Timeout = setInterval(
        (): void => void this.containers.kill(name),
        500,
      );
      await this.containers.kill(name);
      await job.end;
      clearInterval(timer);
    }
    if (this.jobs.get(id) === job) this.jobs.delete(id);
  }
}
