import {
  chown,
  copyFile,
  link,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import { Logger, UnprocessableEntityException } from "@nestjs/common";
import * as z from "zod";

import type { RunnerConfig } from "./config.js";
import {
  fileName,
  type CatalogGame,
  type CatalogRom,
  type GameFile,
} from "./protocol.js";
import { Queue } from "./queue.js";
import {
  CONTAINER_USER,
  type Mount,
  type RoomContainers,
} from "./room-containers.js";

const FOLDER = "library";
const CURRENT = "current.json";
/** Less than the API waits for an answer. */
const CHANGE_TIMEOUT_MS = 110_000;
/** After an update of Archipelago, when all added games are tried again. */
const REBUILD_TIMEOUT_MS: number = 15 * 60_000;

const gamesFile = z.object({
  games: z.array(
    z.object({
      name: z.string(),
      file: z.string().regex(/^[\w-]+$/),
      module: z.string().nullable(),
      version: z.string().nullable(),
      isAvailable: z.boolean(),
      problem: z.string().nullable(),
      missingRoms: z.array(z.string()),
    }),
  ),
  roms: z.array(
    z.object({
      id: z.string().regex(/^\w+\.\w+$/),
      name: z.string(),
      fileName: z.string(),
      games: z.array(z.string()),
      isPresent: z.boolean(),
    }),
  ),
  failures: z.record(z.string(), z.string()),
});
const currentFile = z.object({ version: z.number().int(), image: z.string() });

type Edition = {
  version: number;
  /** The generator that all of its games were tried with. */
  image: string;
  games: CatalogGame[];
  roms: CatalogRom[];
  /** Why added games couldn't be loaded, by their module. */
  failures: Record<string, string>;
  /** How many containers read it right now. */
  readers: number;
};

/** What is new or gone since the last edition, or null for everything. */
type Changed = string[] | null;

/**
 * The games that can be generated: Archipelago's own, the added .apworld files, and
 * the ROMs. Each change makes a new edition, which replaces the last one only when it
 * works. Generating goes on with the edition that it started with.
 */
export class Library {
  private readonly logger: Logger = new Logger("Library");
  /** One change at a time. Others are told to wait. */
  private readonly changes: Queue = new Queue(1, 0);
  private opened: Promise<Edition> | undefined;

  constructor(
    private readonly config: RunnerConfig,
    private readonly containers: RoomContainers,
  ) {}

  private path(...parts: string[]): string {
    return join(this.config.folder, FOLDER, ...parts);
  }

  current(): Promise<Edition> {
    this.opened ??= this.open().catch((error: unknown): never => {
      this.opened = undefined;
      throw error;
    });
    return this.opened;
  }

  private async open(): Promise<Edition> {
    const image: string = await this.containers.imageId(
      this.config.generatorImage,
    );
    let last: z.infer<typeof currentFile> | null = null;
    try {
      last = currentFile.parse(
        JSON.parse(await readFile(this.path(CURRENT), "utf8")),
      );
    } catch {
      // The first time.
    }
    // What a stopped runner left behind.
    await mkdir(this.path(), { recursive: true });
    for (const name of await readdir(this.path())) {
      if (name !== CURRENT && name !== String(last?.version)) {
        await rm(this.path(name), { recursive: true, force: true });
      }
    }
    if (last?.image === image) return this.read(last.version, image);

    // The first edition, or Archipelago was updated.
    const next: number = await this.prepare(last?.version ?? null);
    try {
      return await this.publish(next, null, null, image);
    } catch (error: unknown) {
      this.logger.error(`The added games don't work: ${String(error)}`);
      // Better without them than without any game. They stay in the folder.
      return await this.publish(next, null, null, image, false);
    }
  }

  private async read(version: number, image: string): Promise<Edition> {
    const text: string = await readFile(
      this.path(String(version), "catalog", "games.json"),
      "utf8",
    );
    return { version, image, readers: 0, ...gamesFile.parse(JSON.parse(text)) };
  }

  /** A new folder with the same files. They are links, so it takes no space. */
  private async prepare(from: number | null): Promise<number> {
    const version: number = (from ?? 0) + 1;
    await rm(this.path(String(version)), { recursive: true, force: true });
    for (const name of ["worlds", "roms"]) {
      const target: string = this.path(String(version), name);
      await mkdir(target, { recursive: true });
      if (from === null) continue;
      for (const file of await readdir(this.path(String(from), name))) {
        await link(this.path(String(from), name, file), join(target, file));
      }
    }
    return version;
  }

  private mount(
    version: number,
    name: string,
    target: string = `/${name}`,
    readOnly = true,
  ): Mount {
    return {
      target,
      subpath: `${FOLDER}/${String(version)}/${name}`,
      readOnly,
    };
  }

  /** Lists the games of a new edition, and makes it the current one. */
  private async publish(
    version: number,
    previous: number | null,
    changed: Changed,
    image: string,
    hasWorlds = true,
  ): Promise<Edition> {
    const catalog: string = this.path(String(version), "catalog");
    await rm(catalog, { recursive: true, force: true });
    await mkdir(catalog);
    await chown(catalog, CONTAINER_USER, CONTAINER_USER);
    const output: string = await this.containers.runOnce({
      name: "catalog",
      image: this.config.generatorImage,
      command: ["python", "generator.py", "catalog", JSON.stringify(changed)],
      mounts: [
        this.mount(version, "catalog", "/catalog", false),
        this.mount(version, "roms"),
        ...(hasWorlds ? [this.mount(version, "worlds")] : []),
        ...(previous === null
          ? []
          : [this.mount(previous, "catalog", "/previous")]),
      ],
      memoryMb: this.config.generatorMemoryMb,
      timeoutMs: changed === null ? REBUILD_TIMEOUT_MS : CHANGE_TIMEOUT_MS,
    });
    let edition: Edition;
    try {
      edition = await this.read(version, image);
    } catch {
      this.logger.error(`No list of games: ${output.slice(-1000)}`);
      throw new UnprocessableEntityException(
        "It stops Archipelago, or takes too long to load.",
      );
    }
    // From now on, nothing in there changes.
    await chown(catalog, 0, 0);
    const temporary: string = this.path(`${CURRENT}.part`);
    await writeFile(temporary, JSON.stringify({ version, image }));
    await rename(temporary, this.path(CURRENT));
    return edition;
  }

  /** Lets a container read the current edition, which then isn't deleted. */
  async use<T>(
    names: ("worlds" | "roms" | "catalog")[],
    action: (mounts: Mount[]) => Promise<T>,
  ): Promise<T> {
    const edition: Edition = await this.current();
    edition.readers += 1;
    try {
      return await action(
        names.map((name): Mount => this.mount(edition.version, name)),
      );
    } finally {
      edition.readers -= 1;
      await this.clean(edition);
    }
  }

  private async clean(edition: Edition): Promise<void> {
    if (edition.readers > 0 || edition === (await this.current())) return;
    await rm(this.path(String(edition.version)), {
      recursive: true,
      force: true,
    });
  }

  /** Changes files of the library. Everything stays as it was when it throws. */
  private change(
    changed: string,
    edit: (folder: (...parts: string[]) => string) => Promise<void>,
    accept: (edition: Edition) => void = (): void => undefined,
  ): Promise<Edition> {
    return this.changes.run(async (): Promise<Edition> => {
      const last: Edition = await this.current();
      const version: number = await this.prepare(last.version);
      let next: Edition;
      try {
        await edit((...parts: string[]): string =>
          this.path(String(version), ...parts),
        );
        next = await this.publish(version, last.version, [changed], last.image);
        accept(next);
      } catch (error: unknown) {
        await writeFile(
          this.path(CURRENT),
          JSON.stringify({ version: last.version, image: last.image }),
        );
        await rm(this.path(String(version)), { recursive: true, force: true });
        throw error;
      }
      this.opened = Promise.resolve(next);
      await this.clean(last);
      return next;
    });
  }

  /** Adds an .apworld, or replaces an older one. Returns its games. */
  async addWorld(module: string, file: string): Promise<CatalogGame[]> {
    const { games }: Edition = await this.change(
      module,
      async (folder): Promise<void> => {
        const target: string = folder("worlds", `${module}.apworld`);
        // Not written over, as the last edition has the same file.
        await rm(target, { force: true });
        await copyFile(file, target);
      },
      ({ games: found, failures }: Edition): void => {
        const problem: string | undefined = failures[module];
        if (problem !== undefined) {
          throw new UnprocessableEntityException(
            `It can't be used. ${problem}`,
          );
        }
        if (!found.some((game): boolean => game.module === module)) {
          throw new UnprocessableEntityException("There is no game in it.");
        }
      },
    );
    return games.filter((game): boolean => game.module === module);
  }

  async removeWorld(module: string): Promise<void> {
    await this.change(module, (folder): Promise<void> =>
      rm(folder("worlds", `${module}.apworld`), { force: true }),
    );
  }

  async addRoms(ids: string[], file: string): Promise<void> {
    // A few games can share one file.
    for (const id of ids) {
      await this.change(id, async (folder): Promise<void> => {
        await rm(folder("roms", id), { force: true });
        await copyFile(file, folder("roms", id));
      });
    }
  }

  async removeRom(id: string): Promise<void> {
    await this.change(id, (folder): Promise<void> =>
      rm(folder("roms", id), { force: true }),
    );
  }

  /** Null when there is no such game. */
  async readGameFile(name: string, kind: GameFile): Promise<string | null> {
    const { version, games }: Edition = await this.current();
    const game: CatalogGame | undefined = games.find(
      (one: CatalogGame): boolean => one.name === name,
    );
    if (!game) return null;
    return readFile(
      this.path(String(version), "catalog", `${game.file}.${kind}`),
      "utf8",
    );
  }

  /** Null when it was never added. */
  async openRom(id: string): Promise<Awaited<ReturnType<typeof open>> | null> {
    const { version, roms }: Edition = await this.current();
    const isPresent: boolean = roms.some(
      (rom: CatalogRom): boolean => rom.id === id && rom.isPresent,
    );
    return isPresent ? open(this.path(String(version), "roms", id)) : null;
  }

  /** An added .apworld, for the players. Throws when there is none. */
  async openWorld(module: string): ReturnType<typeof open> {
    const { version }: Edition = await this.current();
    return open(
      this.path(String(version), "worlds", `${fileName.parse(module)}.apworld`),
    );
  }
}
