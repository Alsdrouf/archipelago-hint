import type { Readable } from "node:stream";

import {
  PayloadTooLargeException,
  UnprocessableEntityException,
} from "@nestjs/common";
import * as z from "zod";

import { FINDING_KINDS, type ApworldReport } from "../contract.js";
import type { RunnerConfig } from "./config.js";
import { readAnswer } from "./answer.js";
import type { Library } from "./library.js";
import type { ApworldInfo } from "./protocol.js";
import type { Mount, RoomContainers } from "./room-containers.js";
import { FileTooLargeError, type RoomFiles } from "./room-files.js";

const FOLDER = "uploads";
const TIMEOUT_MS = 60_000;

const apworldReport: z.ZodType<ApworldReport> = z.object({
  findings: z.array(
    z.object({
      kind: z.enum(FINDING_KINDS),
      count: z.number(),
      places: z.array(
        z.object({
          file: z.string(),
          line: z.number().nullable(),
          code: z.string(),
          isImmediate: z.boolean(),
        }),
      ),
    }),
  ),
  addresses: z.array(z.string()),
  fileCount: z.number(),
  codeFileCount: z.number(),
  codeLineCount: z.number(),
  checksum: z.string(),
});
const apworldInfo: z.ZodType<ApworldInfo> = z.object({
  module: z.string().regex(/^[a-z]\w{0,60}$/),
  game: z.string().nullable(),
  version: z.string().nullable(),
  requirements: z.array(z.string()),
  size: z.number(),
  report: apworldReport,
});
const identified = z.object({
  roms: z.array(z.object({ id: z.string(), name: z.string() })).min(1),
});

/** Files that people send, before they are part of the library. */
export class Uploads {
  private romCount = 0;

  constructor(
    private readonly config: RunnerConfig,
    private readonly files: RoomFiles,
    private readonly containers: RoomContainers,
    private readonly library: Library,
  ) {}

  /** Each has a folder of its own, for its container. */
  private async receive(id: string, content: Readable): Promise<void> {
    try {
      await this.files.receive(content, FOLDER, id, "file");
    } catch (error: unknown) {
      await this.remove(id);
      if (error instanceof FileTooLargeError) {
        throw new PayloadTooLargeException("This file is too large.");
      }
      throw error;
    }
  }

  private async run(
    id: string,
    command: string[],
    mounts: Mount[],
  ): Promise<string> {
    return this.containers.runOnce({
      name: `upload-${id}`,
      image: this.config.generatorImage,
      command: ["python", "generator.py", ...command],
      mounts: [
        { target: "/upload", subpath: `${FOLDER}/${id}`, readOnly: true },
        ...mounts,
      ],
      memoryMb: Math.min(1024, this.config.generatorMemoryMb),
      timeoutMs: TIMEOUT_MS,
    });
  }

  /** Keeps an .apworld until the admin decides. Nothing in it runs until then. */
  async addWorld(id: string, content: Readable): Promise<ApworldInfo> {
    await this.receive(id, content);
    try {
      return readAnswer(
        await this.run(id, ["inspect"], []),
        apworldInfo,
        "This file can't be read.",
      );
    } catch (error: unknown) {
      await this.remove(id);
      throw error;
    }
  }

  open(id: string): ReturnType<RoomFiles["openFile"]> {
    return this.files.openFile(FOLDER, id, "file");
  }

  path(id: string): string {
    return this.files.path(FOLDER, id, "file");
  }

  async remove(id: string): Promise<void> {
    await this.files.remove(FOLDER, id);
  }

  /** Finds out which games need this ROM, and gives it to them. */
  async addRom(name: string, content: Readable): Promise<string[]> {
    this.romCount += 1;
    const id = `rom-${String(this.romCount)}`;
    await this.receive(id, content);
    try {
      const output: string = await this.library.use(
        ["worlds"],
        (mounts: Mount[]): Promise<string> =>
          this.run(id, ["identify", name], mounts),
      );
      const { roms } = readAnswer(
        output,
        identified,
        "This file can't be read.",
      );
      const { roms: known } = await this.library.current();
      if (roms.some((rom) => !known.some((one) => one.id === rom.id))) {
        throw new UnprocessableEntityException("No game here needs this file.");
      }
      await this.library.addRoms(
        roms.map((rom): string => rom.id),
        this.path(id),
      );
      return roms.map((rom): string => rom.name);
    } finally {
      await this.remove(id);
    }
  }
}
