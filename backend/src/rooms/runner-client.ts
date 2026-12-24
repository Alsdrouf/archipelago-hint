import type { Readable } from "node:stream";

import { HttpException, Inject, Injectable, Logger } from "@nestjs/common";
import * as z from "zod";

import { CONFIG, type Config } from "../config.js";
import type {
  BackupsResponse,
  EntryYaml,
  GameForm,
  LogResponse,
  ReachableResponse,
  RoomProgressResponse,
  SlotPasswordResponse,
  RoomSettings,
} from "../contract.js";
import type {
  ApworldInfo,
  Catalog,
  CatalogGame,
  CheckedEntry,
  GameInfo,
  Generation,
  Problem,
  RoomContainer,
  RoomTarget,
  SlotPasswords,
} from "../runner/protocol.js";
import { internalHeaders } from "../shared/internal.guard.js";

const TIMEOUT_MS = 120_000;

const errorBody = z.object({ message: z.string() });

type Options = { json?: object; file?: Readable };

/** Asks the runner, which has the containers and files of the rooms. */
@Injectable()
export class RunnerClient {
  private readonly logger: Logger = new Logger("Runner");
  /** So that it is only written down when it starts. */
  private isReachable = true;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  private async send(
    method: string,
    path: string,
    { json, file }: Options = {},
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(new URL(path, this.config.rooms.runnerUrl), {
        method,
        headers: {
          ...internalHeaders(this.config.rooms.secret),
          ...(json && { "content-type": "application/json" }),
          ...(file && { "content-type": "application/zip" }),
        },
        ...(json && { body: JSON.stringify(json) }),
        ...(file && { body: file, duplex: "half" }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (this.isReachable) {
        this.logger.error("The part that runs the rooms can't be reached.");
      }
      this.isReachable = false;
      throw new HttpException(
        "The part of this website that runs the rooms can't be reached.",
        503,
      );
    }
    this.isReachable = true;
    if (response.ok) return response;
    const body = errorBody.safeParse(
      await response.json().catch((): null => null),
    );
    // Its own errors, such as a wrong secret, say nothing to the visitor.
    const isForVisitor: boolean = [404, 409, 413, 422, 503].includes(
      response.status,
    );
    throw new HttpException(
      isForVisitor && body.success
        ? body.data.message
        : "Something went wrong with this room. Try again.",
      isForVisitor ? response.status : 502,
    );
  }

  private async ask<T>(
    method: string,
    path: string,
    options?: Options,
  ): Promise<T> {
    // Both sides are this app, in the same version.
    return (await (await this.send(method, path, options)).json()) as T;
  }

  list(): Promise<RoomContainer[]> {
    return this.ask("GET", "/rooms");
  }

  /** What went wrong there since the last time. */
  takeProblems(): Promise<Problem[]> {
    return this.ask("POST", "/problems/take");
  }

  create(id: string, address: string, game: Readable): Promise<GameInfo> {
    return this.ask(
      "PUT",
      `/rooms/${id}/game?address=${encodeURIComponent(address)}`,
      { file: game },
    );
  }

  async remove(id: string): Promise<void> {
    await this.send("DELETE", `/rooms/${id}`);
  }

  games(): Promise<Catalog> {
    return this.ask("GET", "/games");
  }

  template(name: string): Promise<EntryYaml> {
    return this.ask("GET", `/games/template?name=${encodeURIComponent(name)}`);
  }

  form(name: string): Promise<GameForm> {
    return this.ask("GET", `/games/form?name=${encodeURIComponent(name)}`);
  }

  uploadApworld(id: string, file: Readable): Promise<ApworldInfo> {
    return this.ask("PUT", `/uploads/${id}`, { file });
  }

  uploadedApworld(id: string): Promise<Response> {
    return this.send("GET", `/uploads/${id}`);
  }

  async removeUpload(id: string): Promise<void> {
    await this.send("DELETE", `/uploads/${id}`);
  }

  approveApworld(id: string, module: string): Promise<CatalogGame[]> {
    return this.ask("PUT", `/worlds/${module}?upload=${id}`);
  }

  apworldFile(module: string): Promise<Response> {
    return this.send("GET", `/worlds/${module}`);
  }

  async removeApworld(module: string): Promise<void> {
    await this.send("DELETE", `/worlds/${module}`);
  }

  addRom(name: string, file: Readable): Promise<string[]> {
    return this.ask("POST", `/roms?name=${encodeURIComponent(name)}`, { file });
  }

  rom(id: string): Promise<Response> {
    return this.send("GET", `/roms/${encodeURIComponent(id)}`);
  }

  async removeRom(id: string): Promise<void> {
    await this.send("DELETE", `/roms/${encodeURIComponent(id)}`);
  }

  check(id: string, yaml: string): Promise<CheckedEntry[]> {
    return this.ask("POST", `/rooms/${id}/check`, { json: { yaml } });
  }

  async generate(
    id: string,
    address: string,
    players: string[],
  ): Promise<void> {
    await this.send("POST", `/rooms/${id}/generation`, {
      json: { address, players },
    });
  }

  generation(id: string): Promise<Generation> {
    return this.ask("GET", `/rooms/${id}/generation`);
  }

  async forgetGeneration(id: string): Promise<void> {
    await this.send("DELETE", `/rooms/${id}/generation`);
  }

  start(
    id: string,
    settings: RoomSettings,
    slotPasswords: SlotPasswords,
    isWake: boolean,
  ): Promise<RoomTarget> {
    return this.ask("POST", `/rooms/${id}/start`, {
      json: { settings, slotPasswords, isWake },
    });
  }

  async stop(id: string): Promise<void> {
    await this.send("POST", `/rooms/${id}/stop`);
  }

  log(id: string, after: string): Promise<LogResponse> {
    return this.ask(
      "GET",
      `/rooms/${id}/log?after=${encodeURIComponent(after)}`,
    );
  }

  events(id: string, after: string): Promise<LogResponse> {
    return this.ask(
      "GET",
      `/rooms/${id}/events?after=${encodeURIComponent(after)}`,
    );
  }

  reachable(id: string): Promise<ReachableResponse> {
    return this.ask("GET", `/rooms/${id}/reachable`);
  }

  progress(id: string): Promise<RoomProgressResponse> {
    return this.ask("GET", `/rooms/${id}/progress`);
  }

  /** Null removes it. */
  setSlotPassword(
    id: string,
    slot: number,
    hash: string | null,
  ): Promise<SlotPasswordResponse> {
    return this.ask("PUT", `/rooms/${id}/slots/${String(slot)}/password`, {
      json: { hash },
    });
  }

  /** Lets whoever has the key of this hash look at the room, once. */
  allowWatching(
    id: string,
    slot: number,
    hash: string,
  ): Promise<{ needsRestart: boolean }> {
    return this.ask("POST", `/rooms/${id}/slots/${String(slot)}/watch`, {
      json: { hash },
    });
  }

  async command(id: string, command: string): Promise<void> {
    await this.send("POST", `/rooms/${id}/command`, { json: { command } });
  }

  file(id: string, name: string): Promise<Response> {
    return this.send("GET", `/rooms/${id}/files/${encodeURIComponent(name)}`);
  }

  backups(id: string): Promise<BackupsResponse> {
    return this.ask("GET", `/rooms/${id}/backups`);
  }

  async backUp(id: string): Promise<void> {
    await this.send("POST", `/rooms/${id}/backups`);
  }

  async restore(id: string, name: string): Promise<void> {
    await this.send(
      "POST",
      `/rooms/${id}/backups/${encodeURIComponent(name)}/restore`,
    );
  }
}
