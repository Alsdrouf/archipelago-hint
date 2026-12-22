import Docker from "dockerode";
import { PassThrough } from "node:stream";

import type { LogLine, RoomSettings } from "../contract.js";
import type { RunnerConfig } from "./config.js";
import type { RoomContainer, RoomTarget } from "./protocol.js";

const ROOM_LABEL = "archipelago-hint.room";
const INSTALLATION_LABEL = "archipelago-hint.installation";
const ROOM_PORT = 38281;
/** Archipelago saves the game first. It normally takes under a second. */
const STOP_SECONDS = 30;
const READ_TIMEOUT_MS = 60_000;
const LOG_LINES = 500;
/** How a container ends when it, or Docker itself, is stopped. */
const NORMAL_EXITS: readonly number[] = [0, 137, 143, 255];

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

  /** What every container of a room may do, which is as little as possible. */
  private locked(
    mounts: { target: string; subpath: string; readOnly: boolean }[],
    networkMode: string,
  ): Docker.HostConfig {
    return {
      NetworkMode: networkMode,
      ReadonlyRootfs: true,
      Tmpfs: { "/tmp": "size=64m" },
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      Memory: this.config.memoryMb * 1024 * 1024,
      // The same as the memory, so that it can't use swap.
      MemorySwap: this.config.memoryMb * 1024 * 1024,
      NanoCpus: 1e9,
      PidsLimit: 64,
      LogConfig: {
        Type: "json-file",
        Config: { "max-size": "5m", "max-file": "2" },
      },
      Mounts: mounts.map(
        ({ target, subpath, readOnly }): Docker.MountSettings => ({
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

  /** Runs read_game.py on an uploaded game. Returns what it printed. */
  async readGame(roomId: string, address: string): Promise<string> {
    const container: Docker.Container = await this.docker.createContainer({
      name: `${this.name(roomId)}-read`,
      Image: this.config.image,
      Cmd: ["python", "read_game.py", address],
      Labels: { [INSTALLATION_LABEL]: this.config.prefix },
      HostConfig: this.locked(
        [{ target: "/game", subpath: `${roomId}/game`, readOnly: false }],
        "none",
      ),
    });
    try {
      await container.start();
      const timer: NodeJS.Timeout = setTimeout((): void => {
        void settle(container.kill());
      }, READ_TIMEOUT_MS);
      await container.wait();
      clearTimeout(timer);
      return (await this.readLog(container, { stdout: true })).stdout;
    } finally {
      await settle(container.remove({ force: true }));
    }
  }

  /** Does nothing when it already runs. */
  async start(roomId: string, settings: RoomSettings): Promise<RoomTarget> {
    const target: RoomTarget = { host: this.name(roomId), port: ROOM_PORT };
    if ((await this.inspect(roomId))?.State.Running) return target;
    // What is left of last time.
    await settle(this.get(roomId).remove({ force: true }));
    const container: Docker.Container = await this.docker.createContainer({
      name: this.name(roomId),
      Image: this.config.image,
      Env: [`ROOM_SETTINGS=${JSON.stringify(settings)}`],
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

  async list(withMemory: boolean): Promise<RoomContainer[]> {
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
          return {
            roomId,
            state: "running",
            memoryBytes: withMemory ? await this.memory(roomId) : null,
          };
        }
        const state = (await this.inspect(roomId))?.State;
        return {
          roomId,
          state: state && this.isCrash(state) ? "crashed" : "ended",
          memoryBytes: null,
        };
      }),
    );
    return rooms.filter((room): room is RoomContainer => room !== null);
  }

  private async memory(roomId: string): Promise<number | null> {
    try {
      const { memory_stats } = await this.get(roomId).stats({
        stream: false,
        "one-shot": true,
      });
      return memory_stats.usage;
    } catch (error: unknown) {
      if (hasStatus(error, 404, 409)) return null;
      throw error;
    }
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
    let text: string;
    try {
      const { stdout, stderr } = await this.readLog(this.get(roomId), {
        stdout: true,
        stderr: true,
        timestamps: true,
        tail: LOG_LINES,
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

  /** Types a line in the server's console. False when it doesn't run. */
  async command(roomId: string, command: string): Promise<boolean> {
    if (!(await this.isRunning(roomId))) return false;
    const stream: NodeJS.ReadWriteStream = await this.get(roomId).attach({
      stream: true,
      stdin: true,
      hijack: true,
    });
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
