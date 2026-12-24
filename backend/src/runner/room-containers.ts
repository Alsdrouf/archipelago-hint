import { request, type IncomingMessage } from "node:http";
import { PassThrough, type Duplex } from "node:stream";

import Docker from "dockerode";

import type { LogLine, RoomSettings } from "../contract.js";
import type { RunnerConfig } from "./config.js";
import type { RoomContainer, RoomTarget, SlotPasswords } from "./protocol.js";

const ROOM_LABEL = "archipelago-hint.room";
const INSTALLATION_LABEL = "archipelago-hint.installation";
const ROOM_PORT = 38281;
/** Read by slot_passwords.py. */
const SLOT_PASSWORDS = "SLOT_PASSWORDS";
/** Set by the image of rooms that have watching.py. */
const CAN_WATCH = "CAN_WATCH";
/** Archipelago saves the game first. It normally takes under a second. */
const STOP_SECONDS = 30;
const LOG_LINES = 500;
/** How a container ends when it, or Docker itself, is stopped. */
/** The user inside all of the containers. */
export const CONTAINER_USER = 1000;
/** What activity.py prints for the website, and not for people. */
const EVENT = "@event ";
const NORMAL_EXITS: readonly number[] = [0, 137, 143, 255];

/** A folder of the rooms' volume. */
export type Mount = { target: string; subpath: string; readOnly: boolean };

type Task = {
  /** Only one with this name runs. */
  name: string;
  image: string;
  command: string[];
  mounts: Mount[];
  memoryMb: number;
  timeoutMs: number;
};

function hasStatus(error: unknown, ...codes: number[]): boolean {
  return (
    error instanceof Error &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    codes.includes(error.statusCode)
  );
}

/** Waits, and doesn't mind when it was already so or no longer exists. */
async function settle(action: Promise<unknown>): Promise<void> {
  try {
    await action;
  } catch (error: unknown) {
    if (!hasStatus(error, 304, 404, 409)) throw error;
  }
}

/** The containers of the rooms. This is the only part that controls Docker. */
export class RoomContainers {
  private readonly docker: Docker;

  constructor(private readonly config: RunnerConfig) {
    this.docker = new Docker({ socketPath: config.dockerSocket });
  }

  private name(roomId: string): string {
    return `${this.config.prefix}${roomId}`;
  }

  private get(roomId: string): Docker.Container {
    return this.docker.getContainer(this.name(roomId));
  }

  /** What every container may do, which is as little as possible. */
  private locked(
    mounts: Mount[],
    networkMode: string,
    memoryMb: number,
  ): Docker.HostConfig {
    return {
      NetworkMode: networkMode,
      ReadonlyRootfs: true,
      // It counts as memory.
      Tmpfs: {
        "/tmp": `size=${String(Math.max(64, Math.floor(memoryMb / 4)))}m`,
      },
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      Memory: memoryMb * 1024 * 1024,
      // The same as the memory, so that it can't use swap.
      MemorySwap: memoryMb * 1024 * 1024,
      NanoCpus: 1e9,
      PidsLimit: 64,
      LogConfig: {
        Type: "json-file",
        Config: { "max-size": "5m", "max-file": "2" },
      },
      Mounts: mounts.map(
        ({ target, subpath, readOnly }: Mount): Docker.MountSettings => ({
          Type: "volume",
          Source: this.config.volume,
          Target: target,
          ReadOnly: readOnly,
          VolumeOptions: {
            NoCopy: true,
            Labels: {},
            DriverConfig: { Name: "", Options: {} },
            Subpath: subpath,
          },
        }),
      ),
    };
  }

  /** Changes with every new version of an image. */
  async imageId(name: string): Promise<string> {
    return (await this.docker.getImage(name).inspect()).Id;
  }

  /** Runs a program without a network until it ends. Returns what it printed. */
  async runOnce({
    name,
    image,
    command,
    mounts,
    memoryMb,
    timeoutMs,
  }: Task): Promise<string> {
    const container: Docker.Container = this.get(name);
    // What is left when the runner itself stopped.
    await settle(container.remove({ force: true }));
    await this.docker.createContainer({
      name: this.name(name),
      Image: image,
      Cmd: command,
      Labels: { [INSTALLATION_LABEL]: this.config.prefix },
      HostConfig: this.locked(mounts, "none", memoryMb),
    });
    let timer: NodeJS.Timeout | undefined;
    try {
      await container.start();
      timer = setTimeout((): void => void this.kill(name), timeoutMs);
      await container.wait();
      return (await this.readLog(container, { stdout: true })).stdout;
    } finally {
      clearTimeout(timer);
      await settle(container.remove({ force: true }));
    }
  }

  /** Ends a program that runs once. */
  async kill(name: string): Promise<void> {
    await settle(this.get(name).kill());
  }

  /** Runs read_game.py on an uploaded game. Returns what it printed. */
  readGame(roomId: string, address: string): Promise<string> {
    return this.runOnce({
      name: `${roomId}-read`,
      image: this.config.image,
      command: ["python", "read_game.py", address],
      mounts: [{ target: "/game", subpath: `${roomId}/game`, readOnly: false }],
      memoryMb: this.config.memoryMb,
      timeoutMs: 60_000,
    });
  }

  /** Does nothing when it already runs. */
  async start(
    roomId: string,
    settings: RoomSettings,
    slotPasswords: SlotPasswords,
  ): Promise<RoomTarget> {
    const target: RoomTarget = { host: this.name(roomId), port: ROOM_PORT };
    if ((await this.inspect(roomId))?.State.Running) return target;
    // What is left of last time.
    await settle(this.get(roomId).remove({ force: true }));
    const container: Docker.Container = await this.docker.createContainer({
      name: this.name(roomId),
      Image: this.config.image,
      Env: [
        `ROOM_ID=${roomId}`,
        `ROOM_SETTINGS=${JSON.stringify(settings)}`,
        `${SLOT_PASSWORDS}=${JSON.stringify(slotPasswords)}`,
      ],
      Labels: {
        [ROOM_LABEL]: roomId,
        [INSTALLATION_LABEL]: this.config.prefix,
      },
      // For the console.
      OpenStdin: true,
      HostConfig: this.locked(
        [
          { target: "/game", subpath: `${roomId}/game`, readOnly: true },
          { target: "/save", subpath: `${roomId}/save`, readOnly: false },
        ],
        this.config.network,
        this.config.memoryMb,
      ),
    });
    await container.start();
    return target;
  }

  async stop(roomId: string): Promise<void> {
    const container: Docker.Container = this.get(roomId);
    await settle(container.stop({ t: STOP_SECONDS }));
    await settle(container.remove({ force: true }));
  }

  async isRunning(roomId: string): Promise<boolean> {
    return (await this.inspect(roomId))?.State.Running ?? false;
  }

  /** Whether it ended by itself a moment ago, so trying again is no use. */
  async hasJustCrashed(roomId: string, withinMs: number): Promise<boolean> {
    const state = (await this.inspect(roomId))?.State;
    return (
      state !== undefined &&
      !state.Running &&
      this.isCrash(state) &&
      Date.now() - Date.parse(state.FinishedAt) < withinMs
    );
  }

  private isCrash(state: { ExitCode: number; OOMKilled: boolean }): boolean {
    return state.OOMKilled || !NORMAL_EXITS.includes(state.ExitCode);
  }

  async list(): Promise<RoomContainer[]> {
    const found: Docker.ContainerInfo[] = await this.docker.listContainers({
      all: true,
      filters: {
        label: [ROOM_LABEL, `${INSTALLATION_LABEL}=${this.config.prefix}`],
      },
    });
    const rooms: (RoomContainer | null)[] = await Promise.all(
      found.map(async ({ Labels, State }): Promise<RoomContainer | null> => {
        const roomId: string | undefined = Labels[ROOM_LABEL];
        if (roomId === undefined) return null;
        if (State === "running") {
          return { roomId, state: "running", crash: null };
        }
        const state = (await this.inspect(roomId))?.State;
        return state && this.isCrash(state)
          ? {
              roomId,
              state: "crashed",
              crash: { at: state.FinishedAt, isOutOfMemory: state.OOMKilled },
            }
          : { roomId, state: "ended", crash: null };
      }),
    );
    return rooms.filter((room): room is RoomContainer => room !== null);
  }

  private async inspect(
    roomId: string,
  ): Promise<Docker.ContainerInspectInfo | null> {
    try {
      return await this.get(roomId).inspect();
    } catch (error: unknown) {
      if (hasStatus(error, 404)) return null;
      throw error;
    }
  }

  /** The lines after one that was already read, or the last ones. */
  async log(roomId: string, after: string | null): Promise<LogLine[]> {
    return (await this.readLines(roomId, after, LOG_LINES)).filter(
      ({ text }: LogLine): boolean => !text.startsWith(EVENT),
    );
  }

  /** What happened in the game after a line that was already read, as JSON. */
  async events(roomId: string, after: string): Promise<LogLine[]> {
    return (await this.readLines(roomId, after, "all"))
      .filter(({ text }: LogLine): boolean => text.startsWith(EVENT))
      .map(({ id, text }: LogLine): LogLine => ({
        id,
        text: text.slice(EVENT.length),
      }));
  }

  private async readLines(
    roomId: string,
    after: string | null,
    tail: number | "all",
  ): Promise<LogLine[]> {
    let text: string;
    try {
      const { stdout, stderr } = await this.readLog(this.get(roomId), {
        stdout: true,
        stderr: true,
        timestamps: true,
        ...(tail !== "all" && { tail }),
        // Docker takes seconds with decimals. It repeats the last line.
        ...(after !== null && { since: Math.floor(Date.parse(after) / 1000) }),
      });
      text = stdout + stderr;
    } catch (error: unknown) {
      if (hasStatus(error, 404)) return [];
      throw error;
    }
    return text
      .split("\n")
      .map((line: string): LogLine => {
        const space: number = line.indexOf(" ");
        return { id: line.slice(0, space), text: line.slice(space + 1) };
      })
      .filter(
        ({ id }: LogLine): boolean =>
          id !== "" && (after === null || id > after),
      )
      .sort((a: LogLine, b: LogLine): number => (a.id < b.id ? -1 : 1));
  }

  private async readLog(
    container: Docker.Container,
    options: Omit<Docker.ContainerLogsOptions, "follow">,
  ): Promise<{ stdout: string; stderr: string }> {
    const raw: Buffer = await container.logs({ ...options, follow: false });
    // Docker mixes both kinds of output, with a header before each piece.
    const collect = (): [PassThrough, Buffer[]] => {
      const chunks: Buffer[] = [];
      const stream: PassThrough = new PassThrough();
      stream.on("data", (chunk: Buffer): void => void chunks.push(chunk));
      return [stream, chunks];
    };
    const [stdout, stdoutChunks] = collect();
    const [stderr, stderrChunks] = collect();
    const source: PassThrough = new PassThrough();
    this.docker.modem.demuxStream(source, stdout, stderr);
    source.end(raw);
    await new Promise<void>((resolve): void => {
      source.on("end", (): void => void setImmediate(resolve));
    });
    return {
      stdout: Buffer.concat(stdoutChunks).toString("utf8"),
      stderr: Buffer.concat(stderrChunks).toString("utf8"),
    };
  }

  /**
   * The library can do this too, but it also sends its options as text. Docker
   * sometimes types that in the console, in front of the command.
   */
  private openConsole(roomId: string): Promise<Duplex> {
    return new Promise<Duplex>((resolve, reject): void => {
      request({
        socketPath: this.config.dockerSocket,
        method: "POST",
        path: `/containers/${encodeURIComponent(this.name(roomId))}/attach?stream=1&stdin=1`,
        headers: { Connection: "Upgrade", Upgrade: "tcp" },
      })
        .on("upgrade", (_: IncomingMessage, socket: Duplex): void =>
          resolve(socket),
        )
        .on("response", (response: IncomingMessage): void => {
          response.resume();
          reject(
            new Error(
              `Docker refused the console: ${String(response.statusCode)}`,
            ),
          );
        })
        .on("error", reject)
        .end();
    });
  }

  /**
   * Null removes it. False when the room runs since before there were passwords for
   * slots, so its server doesn't know them.
   */
  async setSlotPassword(
    roomId: string,
    slot: number,
    hash: string | null,
  ): Promise<boolean> {
    const container = await this.inspect(roomId);
    if (!container?.State.Running) return true;
    const isKnown: boolean = container.Config.Env.some((one: string): boolean =>
      one.startsWith(`${SLOT_PASSWORDS}=`),
    );
    if (!isKnown) return false;
    await this.command(roomId, `/slot_password ${String(slot)} ${hash ?? ""}`);
    return true;
  }

  /** The same for a key to look at the room. */
  async allowWatching(
    roomId: string,
    slot: number,
    hash: string,
  ): Promise<boolean> {
    const container = await this.inspect(roomId);
    const isKnown: boolean =
      container?.Config.Env.includes(`${CAN_WATCH}=1`) ?? false;
    if (!isKnown) return false;
    return this.command(roomId, `/watch_key ${String(slot)} ${hash}`);
  }

  /** Types a line in the server's console. False when it doesn't run. */
  async command(roomId: string, command: string): Promise<boolean> {
    if (!(await this.isRunning(roomId))) return false;
    const stream: Duplex = await this.openConsole(roomId);
    await new Promise<void>((resolve, reject): void => {
      stream.on("error", reject);
      stream.write(`${command}\n`, (): void => resolve());
    });
    // Gives Docker the time to pass it on before the connection ends.
    await new Promise<void>((resolve): void => void setTimeout(resolve, 100));
    stream.end();
    return true;
  }
}
