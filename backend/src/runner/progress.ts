import * as z from "zod";

import type { RoomProgressResponse } from "../contract.js";
import { readAnswer } from "./answer.js";
import type { RunnerConfig } from "./config.js";
import { Queue } from "./queue.js";
import type { RoomContainers } from "./room-containers.js";
import type { RoomFiles } from "./room-files.js";

const TIMEOUT_MS = 60_000;

const answer: z.ZodType<RoomProgressResponse> = z.object({
  players: z.record(
    z.string(),
    z.object({
      checked: z.number(),
      total: z.number(),
      lastCheckAt: z.number().nullable(),
      playedSeconds: z.number(),
      finishedAt: z.number().nullable(),
    }),
  ),
});

type Known = { savedAt: number; progress: Promise<RoomProgressResponse> };

/**
 * Reads how far the players are from the saved game, so that its server doesn't have
 * to run. The save is only opened in a container of its own. See progress.py.
 */
export class Progress {
  private readonly queue: Queue = new Queue(1, 20);
  private readonly known: Map<string, Known> = new Map<string, Known>();

  constructor(
    private readonly config: RunnerConfig,
    private readonly files: RoomFiles,
    private readonly containers: RoomContainers,
  ) {}

  /** Only reads it again when there is progress since. */
  async find(id: string): Promise<RoomProgressResponse> {
    const savedAt: number = await this.files.savedAt(id);
    const last: Known | undefined = this.known.get(id);
    if (last?.savedAt === savedAt) return last.progress;
    const progress: Promise<RoomProgressResponse> = this.read(id);
    const next: Known = { savedAt, progress };
    this.known.set(id, next);
    try {
      return await progress;
    } catch (error: unknown) {
      if (this.known.get(id) === next) this.known.delete(id);
      throw error;
    }
  }

  private read(id: string): Promise<RoomProgressResponse> {
    return this.queue.run(async (): Promise<RoomProgressResponse> =>
      readAnswer(
        await this.containers.runOnce({
          name: this.name(id),
          image: this.config.image,
          command: ["python", "progress.py"],
          mounts: [
            { target: "/game", subpath: `${id}/game`, readOnly: true },
            { target: "/save", subpath: `${id}/save`, readOnly: true },
          ],
          memoryMb: this.config.memoryMb,
          timeoutMs: TIMEOUT_MS,
        }),
        answer,
        "The progress of this game couldn't be read.",
      ),
    );
  }

  private name(id: string): string {
    return `${id}-progress`;
  }

  async forget(id: string): Promise<void> {
    const last: Known | undefined = this.known.get(id);
    if (!last) return;
    this.known.delete(id);
    await this.containers.kill(this.name(id));
    // It no longer uses the room's files then.
    await last.progress.catch((): null => null);
  }
}
