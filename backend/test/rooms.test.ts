import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";

import type { RoomDetails, RoomSummary } from "../src/contract.js";
import type { GameInfo } from "../src/runner/protocol.js";
import {
  admin,
  apiUrl,
  config,
  newUser,
  startSite,
  stopSite,
  type Visitor,
} from "./site.js";

const GAME: GameInfo = {
  seed: "1",
  version: "0.6.8",
  players: [
    { slot: 1, name: "Alice", game: "VVVVVV" },
    { slot: 2, name: "Bob", game: "Factorio" },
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
  },
};

/** Stands in for the runner, which needs Docker. */
const running: Set<string> = new Set<string>();
const runner: Server = createServer((request, response): void => {
  assert.equal(request.headers.authorization, `Bearer ${config.rooms.secret}`);
  const [, , id = "", action = ""] = (request.url ?? "").split(/[/?]/);
  const answer = (status: number, body?: unknown): void => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(body === undefined ? "" : JSON.stringify(body));
  };
  request.resume().on("end", (): void => {
    if (id === "" || id.startsWith("memory")) {
      answer(
        200,
        [...running].map((roomId: string) => ({
          roomId,
          state: "running",
          memoryBytes: 1,
        })),
      );
    } else if (action === "game") answer(200, GAME);
    else if (action === "log") answer(200, { lines: [] });
    else if (action === "backups") answer(200, { backups: [] });
    else if (action === "files") answer(200, "data");
    else if (action === "start") {
      running.add(id);
      answer(200, { host: `room-${id}`, port: 38281 });
    } else {
      if (action === "stop" || request.method === "DELETE") running.delete(id);
      answer(204);
    }
  });
});

const asGateway = (
  path: string,
  body: object,
  secret: string,
): Promise<Response> =>
  fetch(`${apiUrl()}/internal/rooms/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

async function moderator(name: string): Promise<Visitor> {
  const [visitor, { id }] = await newUser(name);
  assert.equal(
    (await admin.send("PATCH", `/users/${id}`, { role: "moderator" })).status,
    204,
  );
  return visitor;
}

async function createRoom(visitor: Visitor, name: string): Promise<string> {
  const response: Response = await visitor.send("POST", `/rooms?name=${name}`);
  assert.equal(response.status, 201);
  return ((await response.json()) as { id: string }).id;
}

await describe("rooms", () => {
  let host: Visitor;
  let other: Visitor;
  let player: Visitor;
  let id: string;

  before(async (): Promise<void> => {
    await new Promise<void>((resolve): void => {
      runner.listen(0, "127.0.0.1", resolve);
    });
    const { port } = runner.address() as AddressInfo;
    await startSite({ runnerUrl: `http://127.0.0.1:${String(port)}` });
    host = await moderator("Host");
    other = await moderator("Other");
    [player] = await newUser("Player");
    id = await createRoom(host, "First");
  });

  after(async (): Promise<void> => {
    await stopSite();
    runner.close();
  });

  void test("only moderators and admins create rooms", async () => {
    assert.equal((await player.send("POST", "/rooms?name=x")).status, 403);
    assert.equal((await host.send("POST", "/rooms?name=")).status, 400);
  });

  void test("each room has its own port, until there are no more", async () => {
    const second: string = await createRoom(host, "Second");
    const ports: number[] = await Promise.all(
      [id, second].map(
        async (one: string): Promise<number> =>
          (await host.json<RoomDetails>("GET", `/rooms/${one}`)).port,
      ),
    );
    assert.deepEqual(ports, [28000, 28001]);
    assert.equal((await host.send("POST", "/rooms?name=x")).status, 409);
    assert.equal((await host.send("DELETE", `/rooms/${second}`)).status, 204);
  });

  void test("only the people who manage a room can", async () => {
    const requests: [string, string, object?][] = [
      ["PATCH", "", { name: "Mine" }],
      ["DELETE", ""],
      ["POST", "/state", { action: "stop" }],
      ["GET", "/log"],
      ["POST", "/command", { command: "/help" }],
      ["GET", "/backups"],
      ["POST", "/backups"],
      ["POST", "/backups/x/restore"],
      ["POST", "/moderators", { username: "Other" }],
      ["DELETE", "/moderators/x"],
    ];
    for (const [method, path, body] of requests) {
      for (const visitor of [player, other]) {
        const { status } = await visitor.send(
          method,
          `/rooms/${id}${path}`,
          body,
        );
        assert.equal(status, 403, `${method} ${path}`);
      }
    }
    assert.equal((await host.send("GET", `/rooms/${id}/log`)).status, 200);
    assert.equal((await admin.send("GET", `/rooms/${id}/log`)).status, 200);
  });

  void test("players don't see the spoiler or how it is managed", async () => {
    const path = `/rooms/${id}`;
    const room: RoomDetails = await player.json("GET", path);
    assert.equal(room.management, null);
    assert.doesNotMatch(JSON.stringify(room), /Spoiler/);
    const file = (visitor: Visitor, name: string): Promise<Response> =>
      visitor.send("GET", `${path}/files/${name}`);
    assert.equal((await file(player, "AP_1_Spoiler.txt")).status, 404);
    assert.equal((await file(host, "AP_1_Spoiler.txt")).status, 200);
    const own: Response = await file(player, "AP-1-P2-Bob.zip");
    assert.equal(own.status, 200);
    assert.match(own.headers.get("content-disposition") ?? "", /^attachment/);
    assert.equal((await file(host, "..%2Fgame.zip")).status, 400);
  });

  void test("an admin gives a room to another moderator", async () => {
    const path = `/rooms/${id}/moderators`;
    const add = async (username: string): Promise<number> =>
      (await admin.send("POST", path, { username })).status;
    assert.equal(await add("Player"), 409);
    assert.equal(await add("Nobody"), 404);
    assert.equal(await add("other"), 204);
    assert.equal((await other.send("GET", `/rooms/${id}/log`)).status, 200);
    assert.equal((await other.send("DELETE", `/rooms/${id}`)).status, 403);
    const { management }: RoomDetails = await admin.json("GET", `/rooms/${id}`);
    const [{ id: userId } = { id: "" }] = management?.moderators ?? [];
    assert.equal((await admin.send("DELETE", `${path}/${userId}`)).status, 204);
    assert.equal((await other.send("GET", `/rooms/${id}/log`)).status, 403);
  });

  void test("a room is only listed when its moderator wants that", async () => {
    const list = async (view: string): Promise<string[]> =>
      (await player.json<RoomSummary[]>("GET", `/rooms?view=${view}`)).map(
        ({ name }: RoomSummary): string => name,
      );
    assert.deepEqual(await list("public"), []);
    await host.send("PATCH", `/rooms/${id}`, { isPublic: true });
    assert.deepEqual(await list("public"), ["First"]);
    assert.deepEqual(await list("mine"), []);
    assert.equal((await player.send("GET", "/rooms?view=all")).status, 403);
  });

  void test("a slot belongs to one account", async () => {
    const path = `/rooms/${id}/players/2`;
    assert.equal((await player.send("PUT", path)).status, 204);
    assert.equal((await other.send("PUT", path)).status, 409);
    await other.send("DELETE", path);
    const [mine]: RoomSummary[] = await player.json("GET", "/rooms");
    assert.deepEqual(mine?.ownSlots, ["Bob"]);
    await host.send("DELETE", path);
    assert.deepEqual(await player.json("GET", "/rooms"), []);
    assert.equal(
      (await player.send("PUT", `/rooms/${id}/players/7`)).status,
      404,
    );
  });

  void test("a connection wakes a room, unless a moderator stopped it", async () => {
    const { secret } = config.rooms;
    const open = async (port: number, given = secret): Promise<number> =>
      (await asGateway("open", { port }, given)).status;
    assert.equal(await open(28000, "wrong"), 401);
    assert.equal(await open(28001), 404);
    running.clear();
    assert.equal(await open(28000), 200);
    assert.ok(running.has(id));
    await host.send("POST", `/rooms/${id}/state`, { action: "stop" });
    assert.equal(await open(28000), 404);
    assert.ok(!running.has(id));
    const room: RoomDetails = await player.json("GET", `/rooms/${id}`);
    assert.equal(room.state, "stopped");
  });

  void test("settings and commands are checked", async () => {
    const change = async (settings: object): Promise<number> =>
      (await host.send("PATCH", `/rooms/${id}`, { settings })).status;
    assert.equal(await change({ ...GAME.settings, hintCost: 5 }), 204);
    assert.equal(await change({ ...GAME.settings, hintCost: 101 }), 400);
    assert.equal(await change({ ...GAME.settings, password: "a\nb" }), 400);
    assert.equal(await change({ ...GAME.settings, extra: 1 }), 400);
    const { status } = await host.send("POST", `/rooms/${id}/command`, {
      command: "/players\n/exit",
    });
    assert.equal(status, 400);
  });
});
