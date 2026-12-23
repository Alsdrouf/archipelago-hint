import { Logger } from "@nestjs/common";
import * as z from "zod";

import type { ReachableResponse } from "../contract.js";
import { readAnswer } from "./answer.js";
import type { RunnerConfig } from "./config.js";
import { RULES_FOLDER, SEED_FILE } from "./games.js";
import type { Library } from "./library.js";
import { Queue } from "./queue.js";
import type { Mount, RoomContainers } from "./room-containers.js";
import type { RoomFiles } from "./room-files.js";

const TIMEOUT_MS: number = 5 * 60_000;
/** Making a game again takes a while, so not for every single check. */
const PAUSE_MS = 30_000;

const answer = z.object({
  reachable: z.record(z.string(), z.array(z.number())),
});

type Known = {
  /** Null when it isn't known, such as after an update of a game. */
  reachable: Record<string, number[]> | null;
  /** The time of the progress that it belongs to. */
  savedAt: number;
  checkedAt: number;
};

/** Finds out what players can reach, in a container of its own. See reach.py. */
export class Reachable {
  private readonly logger: Logger = new Logger("Reachable");
  private readonly queue: Queue = new Queue(1, 5);
  private readonly known: Map<string, Known> = new Map<string, Known>();
  private readonly running: Map<string, Promise<void>> = new Map<
    string,
    Promise<void>
  >();

  constructor(
    private readonly config: RunnerConfig,
    private readonly files: RoomFiles,
    private readonly containers: RoomContainers,
    private readonly library: Library,
  ) {}

  /** What is known already. It looks again when there is progress since. */
  async find(id: string): Promise<ReachableResponse> {
    const seed: string | null = await this.files.readText(
      id,
      RULES_FOLDER,
      SEED_FILE,
    );
    // It was made somewhere else, or before the settings were kept.
    if (seed === null) return { reachable: null, isUpdating: false };
    const savedAt: number = await this.files.savedAt(id);
    const last: Known | undefined = this.known.get(id);
    const isOld: boolean = last?.savedAt !== savedAt;
    if (
      isOld &&
      !this.running.has(id) &&
      Date.now() - (last?.checkedAt ?? 0) > PAUSE_MS
    ) {
      const run: Promise<void> = this.update(id, seed, savedAt).finally(
        (): void => void this.running.delete(id),
      );
      this.running.set(id, run);
    }
    return { reachable: last?.reachable ?? null, isUpdating: isOld };
  }

  private async update(
    id: string,
    seed: string,
    savedAt: number,
  ): Promise<void> {
    let reachable: Known["reachable"] = null;
    try {
      const output: string = await this.queue.run((): Promise<string> =>
        this.library.use(
          ["catalog", "worlds", "roms"],
          (mounts: Mount[]): Promise<string> =>
            this.containers.runOnce({
              name: this.name(id),
              image: this.config.generatorImage,
              command: ["python", "generator.py", "reach", seed],
              mounts: [
                {
                  target: "/players",
                  subpath: `${id}/${RULES_FOLDER}/players`,
                  readOnly: true,
                },
                { target: "/game", subpath: `${id}/game`, readOnly: true },
                { target: "/save", subpath: `${id}/save`, readOnly: true },
                ...mounts,
              ],
              memoryMb: this.config.generatorMemoryMb,
              timeoutMs: TIMEOUT_MS,
            }),
        ),
      );
      const found = readAnswer(output, answer, "It took too much time.");
      if (Object.keys(found.reachable).length > 0) reachable = found.reachable;
    } catch (error: unknown) {
      this.logger.warn(`Nothing is known about ${id}: ${String(error)}`);
    }
    this.known.set(id, { reachable, savedAt, checkedAt: Date.now() });
  }

  private name(id: string): string {
    return `${id}-reach`;
  }

  async forget(id: string): Promise<void> {
    const run: Promise<void> | undefined = this.running.get(id);
    if (run) {
      await this.containers.kill(this.name(id));
      await run;
    }
    this.known.delete(id);
  }
}
