import { constants } from "node:fs";
import {
  chown,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  type FileHandle,
} from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  Readable,
  Transform,
  Writable,
  type TransformCallback,
} from "node:stream";
import { createInflate } from "node:zlib";

import {
  BACKUP_REASONS,
  GAME_BYTES_MAX,
  type Backup,
  type BackupReason,
} from "../contract.js";
import { CONTAINER_USER } from "./room-containers.js";

const SAVE = "game.apsave";
const KEPT_BACKUPS: Record<BackupReason, number> = {
  auto: 72,
  manual: 20,
  restore: 20,
};

export class FileTooLargeError extends Error {}

/** Far more than any progress. It has to fit in the memory. */
const FILE_BYTES_MAX: number = 4 * GAME_BYTES_MAX;

/**
 * Rooms can write to some folders, so links in them are never followed, and what isn't
 * a file is refused instead of waiting for it.
 */
async function openPlain(path: string): Promise<FileHandle> {
  const file: FileHandle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  const about = await file.stat();
  if (about.isFile() && about.size <= FILE_BYTES_MAX) return file;
  await file.close();
  throw new Error(`${path} isn't a file, or is too large.`);
}

/**
 * Throws when it is damaged. Never holds all of what is in it, as players can store
 * text there that takes little space until then.
 */
async function checkCompressed(data: Buffer): Promise<void> {
  await pipeline(
    Readable.from([data]),
    createInflate(),
    new Writable({ write: (_, __, done): void => done() }),
  );
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function readIfThere(path: string): Promise<Buffer | null> {
  let file: FileHandle;
  try {
    file = await openPlain(path);
  } catch (error: unknown) {
    if (isMissing(error)) return null;
    throw error;
  }
  try {
    return await file.readFile();
  } finally {
    await file.close();
  }
}

/**
 * The files of the rooms. Each room has a folder with:
 * - game: the uploaded game and the players' files
 * - save: the progress, the only part a running room can write to
 * - backups: copies of the progress
 */
export class RoomFiles {
  constructor(private readonly folder: string) {}

  path(...parts: string[]): string {
    return join(this.folder, ...parts);
  }

  async create(roomId: string, game: Readable): Promise<void> {
    await this.removeGame(roomId);
    await mkdir(this.path(roomId, "backups"), { recursive: true });
    for (const name of ["game", "save"]) {
      await mkdir(this.path(roomId, name));
      await chown(this.path(roomId, name), CONTAINER_USER, CONTAINER_USER);
    }
    await this.receive(game, roomId, "game", "game.zip");
  }

  /** Writes a new file of someone, which can't be too large. */
  async receive(content: Readable, ...parts: string[]): Promise<void> {
    await mkdir(this.path(...parts, ".."), { recursive: true });
    let size = 0;
    const limit: Transform = new Transform({
      transform(chunk: Buffer, _, done: TransformCallback): void {
        size += chunk.length;
        if (size > GAME_BYTES_MAX) done(new FileTooLargeError());
        else done(null, chunk);
      },
    });
    const file: FileHandle = await open(this.path(...parts), "wx", 0o644);
    await pipeline(content, limit, file.createWriteStream());
  }

  async removeGame(roomId: string): Promise<void> {
    for (const name of ["game", "save"]) await this.remove(roomId, name);
  }

  /** After reading the game, its files never change again. */
  async seal(roomId: string): Promise<void> {
    const files: string = this.path(roomId, "game", "files");
    if (!(await lstat(files)).isDirectory()) {
      throw new Error(`The files of ${roomId} are not in a folder.`);
    }
    for (const path of [this.path(roomId, "game"), files]) {
      await chown(path, 0, 0);
    }
  }

  /** Everything of a room, or only one of its folders. */
  async remove(roomId: string, ...parts: string[]): Promise<void> {
    await rm(this.path(roomId, ...parts), { recursive: true, force: true });
  }

  async removeIfEmpty(roomId: string): Promise<void> {
    try {
      await rmdir(this.path(roomId));
    } catch {
      // It has files, or is gone.
    }
  }

  /** Makes an empty folder. The containers can only write to it if asked. */
  async makeFolder(
    roomId: string,
    name: string,
    isWritable: boolean,
  ): Promise<void> {
    await this.remove(roomId, name);
    await mkdir(this.path(roomId, name), { recursive: true });
    if (isWritable) {
      await chown(this.path(roomId, name), CONTAINER_USER, CONTAINER_USER);
    }
  }

  writeText(
    roomId: string,
    folder: string,
    name: string,
    text: string,
  ): Promise<void> {
    return this.write(this.path(roomId, folder, name), Buffer.from(text));
  }

  /** A file of a player. Null when there is none with this name. */
  openGameFile(
    roomId: string,
    name: string,
  ): Promise<{ stream: Readable; size: number } | null> {
    return this.openFile(roomId, "game", "files", name);
  }

  async openFile(
    roomId: string,
    ...parts: string[]
  ): Promise<{ stream: Readable; size: number } | null> {
    let file: FileHandle;
    try {
      file = await openPlain(this.path(roomId, ...parts));
    } catch (error: unknown) {
      if (isMissing(error)) return null;
      throw error;
    }
    const { size } = await file.stat();
    return { stream: file.createReadStream(), size };
  }

  /** Newest first. */
  async listBackups(roomId: string): Promise<Backup[]> {
    const names: string[] = await readdir(this.path(roomId, "backups"));
    const backups: Backup[] = [];
    for (const name of names) {
      const [, time, reason] =
        /^(\d+)-([a-z]+)\.apsave$/.exec(name) ?? ([] as string[]);
      const known: BackupReason | undefined = BACKUP_REASONS.find(
        (one: BackupReason): boolean => one === reason,
      );
      if (time === undefined || known === undefined) continue;
      const { size } = await stat(this.path(roomId, "backups", name));
      backups.push({
        name,
        createdAt: new Date(Number(time)).toISOString(),
        reason: known,
        size,
      });
    }
    return backups.sort((a: Backup, b: Backup): number =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  /** False when there is no progress yet. */
  async backUp(roomId: string, reason: BackupReason): Promise<boolean> {
    const data: Buffer | null = await readIfThere(
      this.path(roomId, "save", SAVE),
    );
    if (data === null) return false;
    // A damaged save must not push out the good ones.
    await checkCompressed(data);
    await this.write(
      this.path(roomId, "backups", `${String(Date.now())}-${reason}.apsave`),
      data,
    );
    const old: Backup[] = (await this.listBackups(roomId))
      .filter((backup: Backup): boolean => backup.reason === reason)
      .slice(KEPT_BACKUPS[reason]);
    for (const { name } of old) await rm(this.path(roomId, "backups", name));
    return true;
  }

  /** A small text file. Null when there is none. */
  async readText(roomId: string, ...parts: string[]): Promise<string | null> {
    return (
      (await readIfThere(this.path(roomId, ...parts)))?.toString("utf8") ?? null
    );
  }

  /** When the progress was last written. 0 when nobody has played yet. */
  async savedAt(roomId: string): Promise<number> {
    try {
      return (await stat(this.path(roomId, "save", SAVE))).mtimeMs;
    } catch (error: unknown) {
      if (isMissing(error)) return 0;
      throw error;
    }
  }

  /** When there is progress that the newest backup doesn't have yet. */
  async hasNewProgress(roomId: string): Promise<boolean> {
    const [newest]: Backup[] = await this.listBackups(roomId);
    const savedAt: number = await this.savedAt(roomId);
    return savedAt > 0 && (!newest || savedAt > Date.parse(newest.createdAt));
  }

  /** The room must not be running. False when there is no such backup. */
  async restore(roomId: string, name: string): Promise<boolean> {
    const data: Buffer | null = await readIfThere(
      this.path(roomId, "backups", name),
    );
    if (data === null) return false;
    const target: string = this.path(roomId, "save", SAVE);
    await this.write(target, data);
    await chown(target, CONTAINER_USER, CONTAINER_USER);
    return true;
  }

  /** Never leaves half a file behind. */
  private async write(path: string, data: Buffer): Promise<void> {
    const temporary = `${path}.part`;
    await rm(temporary, { force: true });
    const file: FileHandle = await open(temporary, "wx", 0o644);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  }
}
