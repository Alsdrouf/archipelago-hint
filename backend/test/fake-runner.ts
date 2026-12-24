import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { ApworldReport, PlayerActivity } from "../src/contract.js";
import type {
  Catalog,
  GameInfo,
  Generation,
  Problem,
} from "../src/runner/protocol.js";
import { config } from "./site.js";

/** What it finds in each .apworld. */
export const REPORT: ApworldReport = {
  findings: [
    {
      kind: "programs",
      count: 1,
      places: [
        {
          file: "first/__init__.py",
          line: 3,
          code: 'os.system("calc")',
          isImmediate: true,
        },
      ],
    },
  ],
  addresses: ["example.com"],
  fileCount: 2,
  codeFileCount: 1,
  codeLineCount: 10,
  checksum: "0".repeat(64),
};
export const GAME: GameInfo = {
  seed: "1",
  version: "0.6.8",
  players: [
    // As it was before goals were read.
    { slot: 1, name: "Alice", game: "VVVVVV" },
    {
      slot: 2,
      name: "Bob",
      game: "Factorio",
      goal: { goal: "Rocket", related: [] },
    },
  ],
  files: [
    { name: "AP-1-P2-Bob.zip", slot: 2, isSpoiler: false, size: 4 },
    { name: "AP_1_Spoiler.txt", slot: null, isSpoiler: true, size: 4 },
  ],
  settings: {
    password: "",
    hintCost: 10,
    releaseMode: "auto",
    collectMode: "auto",
    remainingMode: "goal",
    freeHintMinutes: 0,
    stuckHintMinutes: 0,
    slotPasswords: false,
  },
};

/** How far each player is. */
export const ACTIVITY: PlayerActivity = {
  checked: 3,
  total: 12,
  lastCheckAt: 1_800_000_000,
  playedSeconds: 60,
  finishedAt: null,
};

const own = {
  module: null,
  version: null,
  problem: null,
  missingRoms: [],
  isAvailable: true,
};
const catalog: Catalog = {
  games: [
    { ...own, name: "VVVVVV", file: "0" },
    {
      ...own,
      name: "Zelda",
      file: "1",
      isAvailable: false,
      missingRoms: ["zelda.rom"],
    },
  ],
  roms: [
    {
      id: "zelda.rom",
      name: "Zelda ROM",
      fileName: "zelda.sfc",
      games: ["Zelda"],
      isPresent: false,
    },
  ],
  failures: {},
};
/** The .apworld files that it has, sent and in use. */
export const uploads: Set<string> = new Set<string>();
export const worlds: Set<string> = new Set<string>();

/** What it says about the games that are being made. */
export const generations: Map<string, Generation> = new Map<
  string,
  Generation
>();
/** The settings of each game that it was asked to make. */
export const generated: string[][] = [];

/** What happened in the game. Each is only told once. */
export const events: string[] = [];
/** The passwords of slots that each start got, and those set since. */
export const started: Record<string, string>[] = [];
export const slotHashes: (string | null)[] = [];
/** Of the keys to look at a room. */
export const watchHashes: string[] = [];
/** When each of them was first read. */
const eventTimes: string[] = [];
/** What was typed in the console. */
export const commands: string[] = [];

/** Rooms that crashed, and when. */
export const crashes: Map<string, string> = new Map<string, string>();
export const problems: Problem[] = [];

/** Stands in for the runner, which needs Docker. */
export const running: Set<string> = new Set<string>();
const runner: Server = createServer((request, response): void => {
  assert.equal(request.headers.authorization, `Bearer ${config.rooms.secret}`);
  const [, kind, id = "", action = ""] = (request.url ?? "").split(/[/?]/);
  const answer = (status: number, body?: unknown): void => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(body === undefined ? "" : JSON.stringify(body));
  };
  let body = "";
  request.on("data", (part: Buffer): void => {
    body += part.toString();
  });
  request.on("end", (): void => {
    if (kind === "problems") answer(200, problems.splice(0));
    else if (kind === "games") {
      answer(200, id === "template" ? { yaml: "name: Player" } : catalog);
    } else if (kind === "uploads") {
      // The "file" of these tests is the name of its module.
      if (request.method === "PUT" && body === "bad") {
        answer(422, { message: "This isn't an .apworld file." });
      } else if (request.method === "PUT") {
        uploads.add(id);
        answer(200, {
          module: body,
          game: body,
          version: "1.0.0",
          requirements: [],
          size: body.length,
          report: REPORT,
        });
      } else {
        if (request.method === "DELETE") uploads.delete(id);
        answer(request.method === "DELETE" ? 204 : 200, "file");
      }
    } else if (kind === "worlds") {
      if (request.method === "PUT" && id === "broken") {
        answer(422, { message: "It can't be used." });
      } else if (request.method === "PUT") {
        worlds.add(id);
        uploads.delete((request.url ?? "").split("upload=")[1] ?? "");
        const game = { ...own, name: `Game ${id}`, file: id, module: id };
        catalog.games = [
          ...catalog.games.filter(({ module }) => module !== id),
          game,
        ];
        answer(200, [game]);
      } else {
        if (request.method === "DELETE") worlds.delete(id);
        answer(request.method === "DELETE" ? 204 : 200, "file");
      }
    } else if (kind === "roms" && request.method === "GET") {
      answer(200, "rom");
    } else if (kind === "roms") {
      catalog.roms = catalog.roms.map((rom) => ({
        ...rom,
        isPresent: request.method === "POST",
      }));
      answer(
        request.method === "DELETE" ? 204 : 200,
        request.method === "DELETE" ? undefined : ["Zelda ROM"],
      );
    } else if (action === "check") {
      // The "YAML" of these tests is names with commas.
      const { yaml } = JSON.parse(body) as { yaml: string };
      if (yaml === "bad") answer(422, { message: "This isn't valid YAML." });
      else {
        answer(
          200,
          yaml.split(",").map((name) => ({ name, game: "VVVVVV", yaml: name })),
        );
      }
    } else if (action === "generation") {
      if (request.method === "GET") {
        const status = generations.get(id);
        answer(status ? 200 : 404, status ?? {});
      } else if (request.method === "DELETE") {
        generations.delete(id);
        answer(204);
      } else {
        generations.set(id, { state: "running" });
        generated.push((JSON.parse(body) as { players: string[] }).players);
        answer(202);
      }
    } else if (id === "") {
      answer(200, [
        ...[...running].map((roomId) => ({
          roomId,
          state: "running",
          crash: null,
        })),
        ...[...crashes].map(([roomId, crashedAt]) => ({
          roomId,
          state: "crashed",
          crash: { at: crashedAt, isOutOfMemory: true },
        })),
      ]);
    } else if (action === "game") answer(200, GAME);
    else if (action === "log") {
      const text: string | undefined = commands.at(-1);
      answer(200, { lines: text ? [{ id: "1", text: `Did ${text}` }] : [] });
    } else if (action === "events") {
      while (eventTimes.length < events.length) {
        eventTimes.push(new Date().toISOString());
      }
      const after: string = decodeURIComponent(
        (request.url ?? "").split("after=")[1] ?? "",
      );
      const lines = events
        .map((text, index) => ({ id: eventTimes[index] ?? "", text }))
        .filter(({ id: at }): boolean => at > after);
      answer(200, { lines });
    } else if (action === "command") {
      commands.push((JSON.parse(body) as { command: string }).command);
      answer(204);
    } else if (action === "reachable") {
      answer(200, { reachable: { 1: [5] }, isUpdating: false });
    } else if (action === "slots" && request.method === "POST") {
      watchHashes.push((JSON.parse(body) as { hash: string }).hash);
      answer(200, { needsRestart: false });
    } else if (action === "slots") {
      slotHashes.push((JSON.parse(body) as { hash: string | null }).hash);
      answer(200, { needsRestart: false });
    } else if (action === "progress") {
      answer(200, { players: { 1: ACTIVITY } });
    } else if (action === "backups") answer(200, { backups: [] });
    else if (action === "files") answer(200, "data");
    else if (action === "start") {
      running.add(id);
      started.push(
        (JSON.parse(body) as { slotPasswords: Record<string, string> })
          .slotPasswords,
      );
      answer(200, { host: `room-${id}`, port: 38281 });
    } else {
      if (action === "stop" || request.method === "DELETE") running.delete(id);
      answer(204);
    }
  });
});

/** Returns its address. */
export async function startRunner(): Promise<string> {
  await new Promise<void>((resolve): void => {
    runner.listen(0, "127.0.0.1", resolve);
  });
  const { port } = runner.address() as AddressInfo;
  return `http://127.0.0.1:${String(port)}`;
}

export function stopRunner(): void {
  runner.close();
}
