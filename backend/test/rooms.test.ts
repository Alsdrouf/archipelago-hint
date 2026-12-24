import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";

import type {
  CurrentRoomResponse,
  RoomDetails,
  RoomSummary,
  WatchResponse,
} from "../src/contract.js";
import {
  GAME,
  commands,
  generations,
  running,
  startRunner,
  stopRunner,
  watchHashes,
} from "./fake-runner.js";
import {
  Visitor,
  admin,
  apiUrl,
  config,
  onDatabase,
  startSite,
  stopSite,
} from "./site.js";

const { secret } = config.rooms;

const asGateway = (path: string, given: string = secret): Promise<Response> =>
  fetch(`${apiUrl()}/internal/room/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${given}` },
  });

async function importRoom(
  name: string,
  previous: "keep" | "delete" = "keep",
): Promise<string> {
  const response: Response = await admin.send(
    "POST",
    `/rooms?name=${name}&previous=${previous}`,
  );
  assert.equal(response.status, 201);
  return ((await response.json()) as { id: string }).id;
}

const send = async (
  visitor: Visitor,
  method: string,
  path: string,
  body?: object,
): Promise<number> => (await visitor.send(method, path, body)).status;

await describe("rooms", () => {
  const player: Visitor = new Visitor();
  let id: string;

  const list = async (): Promise<string[]> =>
    (await admin.json<RoomSummary[]>("GET", "/rooms")).map(
      ({ name, isCurrent }): string => (isCurrent ? `[${name}]` : name),
    );

  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("there is none at first", async () => {
    const { room }: CurrentRoomResponse = await player.json(
      "GET",
      "/rooms/current",
    );
    assert.equal(room, null);
    assert.equal((await asGateway("open")).status, 404);
    id = await importRoom("First");
  });

  void test("only the admin can manage it", async () => {
    const requests: [string, string, object?][] = [
      ["GET", ""],
      ["POST", "?name=x&previous=delete"],
      ["POST", "/lobby", { name: "x", gamesPerPlayer: 1, previous: "delete" }],
      ["PATCH", `/${id}`, { name: "Mine" }],
      ["DELETE", `/${id}`],
      ["POST", `/${id}/open`],
      ["POST", `/${id}/state`, { action: "stop" }],
      ["GET", `/${id}/log`],
      ["POST", `/${id}/command`, { command: "/help" }],
      ["GET", `/${id}/backups`],
      ["POST", `/${id}/backups`],
      ["POST", `/${id}/backups/x/restore`],
      ["POST", `/${id}/generation`],
      ["DELETE", `/${id}/generation`],
    ];
    for (const [method, path, body] of requests) {
      assert.equal(
        await send(player, method, `/rooms${path}`, body),
        401,
        `${method} ${path}`,
      );
    }
    assert.equal(await send(admin, "GET", `/rooms/${id}/log`), 200);
    assert.equal(await send(admin, "POST", "/rooms?name=&previous=keep"), 400);
    assert.equal(await send(admin, "POST", "/rooms?name=x"), 400);
  });

  void test("players don't see the spoiler or how it is managed", async () => {
    const room: RoomDetails = await player.room();
    assert.equal(room.management, null);
    assert.doesNotMatch(JSON.stringify(room), /Spoiler/);
    assert.ok((await admin.room()).management);
    const file = (visitor: Visitor, name: string): Promise<Response> =>
      visitor.send("GET", `/rooms/${id}/files/${name}`);
    assert.equal((await file(player, "AP_1_Spoiler.txt")).status, 404);
    assert.equal((await file(admin, "AP_1_Spoiler.txt")).status, 200);
    const own: Response = await file(player, "AP-1-P2-Bob.zip");
    assert.equal(own.status, 200);
    assert.match(own.headers.get("content-disposition") ?? "", /^attachment/);
    assert.equal((await file(admin, "..%2Fgame.zip")).status, 400);
  });

  void test("everyone sees the goals, also when an older room has none", async () => {
    assert.deepEqual(
      (await player.room()).players.map(({ goal }) => goal),
      [null, { goal: "Rocket", related: [] }],
    );
  });

  void test("a connection wakes it, unless the admin stopped it", async () => {
    assert.equal((await asGateway("open", "wrong")).status, 401);
    running.clear();
    assert.equal((await asGateway("open")).status, 200);
    assert.ok(running.has(id));
    await onDatabase(
      `update room set "lastActiveAt" = now() - interval '1 day'`,
    );
    assert.equal((await asGateway("active")).status, 204);
    const [row] = await onDatabase(
      `select "lastActiveAt" > now() - interval '1 hour' as recent from room`,
    );
    assert.equal(row?.recent, true);
    await admin.send("POST", `/rooms/${id}/state`, { action: "stop" });
    assert.equal((await asGateway("open")).status, 404);
    assert.ok(!running.has(id));
    assert.equal((await player.room()).state, "stopped");
    await admin.send("POST", `/rooms/${id}/state`, { action: "start" });
  });

  void test("settings and commands are checked", async () => {
    const change = (settings: object): Promise<number> =>
      send(admin, "PATCH", `/rooms/${id}`, { settings });
    assert.equal(await change({ ...GAME.settings, hintCost: 5 }), 204);
    assert.equal(await change({ ...GAME.settings, hintCost: 101 }), 400);
    assert.equal(await change({ ...GAME.settings, password: "a\nb" }), 400);
    assert.equal(await change({ ...GAME.settings, extra: 1 }), 400);
    const command = "/players\n/exit";
    assert.equal(
      await send(admin, "POST", `/rooms/${id}/command`, { command }),
      400,
    );
  });

  void test("the admin helps a player without knowing the commands", async () => {
    const path = (slot: number): string =>
      `/rooms/${id}/players/${String(slot)}/action`;
    const release = { action: "release" };
    assert.equal(await send(player, "POST", path(1), release), 401);
    assert.equal(await send(admin, "POST", path(9), release), 404);
    assert.equal(await send(admin, "POST", path(1), { action: "ban" }), 400);
    const item = { action: "item", item: "Rocket\n/exit" };
    assert.equal(await send(admin, "POST", path(2), item), 400);
    assert.deepEqual(await admin.json("POST", path(1), release), {
      answer: ["Did /release Alice"],
    });
    await admin.json("POST", path(2), { action: "item", item: 'A" /exit' });
    assert.deepEqual(commands, [
      "/release Alice",
      String.raw`/send "Bob" "A\" /exit"`,
    ]);
  });

  void test("the admin looks at the room without being a player", async () => {
    const path = (slot: number): string =>
      `/rooms/${id}/players/${String(slot)}/watch`;
    assert.equal(await send(player, "POST", path(1)), 401);
    assert.equal(await send(admin, "POST", path(9)), 404);
    const { key } = await admin.json<WatchResponse>("POST", path(2));
    assert.ok(key);
    const hash: string = createHash("sha256").update(key).digest("hex");
    assert.match(key, /^watch:[\w-]{43}$/);
    // The room only gets the hash.
    assert.equal(watchHashes.pop(), hash);
  });

  void test("everyone sees what can be reached", async () => {
    assert.deepEqual(await player.json("GET", `/rooms/${id}/reachable`), {
      reachable: { 1: [5] },
      isUpdating: false,
    });
    assert.equal(await send(player, "GET", "/rooms/nope/reachable"), 404);
  });

  void test("another one takes its place, and it can come back", async () => {
    assert.ok(running.has(id));
    const second: string = await importRoom("Second");
    assert.ok(!running.has(id));
    assert.deepEqual(await list(), ["[Second]", "First"]);
    assert.equal((await player.room()).name, "Second");
    // Players can't use one that is kept, not even with its old address.
    const file = `/rooms/${id}/files/AP-1-P2-Bob.zip`;
    assert.equal(await send(player, "GET", file), 404);
    assert.equal(await send(admin, "GET", file), 200);
    const start = { action: "start" };
    assert.equal(await send(admin, "POST", `/rooms/${id}/state`, start), 404);
    await asGateway("open");
    assert.deepEqual([...running], [second]);

    assert.equal(await send(admin, "POST", `/rooms/${id}/open`), 204);
    assert.deepEqual(await list(), ["[First]", "Second"]);
    assert.equal(running.size, 0);
    assert.equal((await admin.room()).management?.settings.hintCost, 5);
    await asGateway("open");
    assert.deepEqual([...running], [id]);
    assert.equal(await send(admin, "DELETE", `/rooms/${second}`), 204);
  });

  void test("the previous one can be deleted instead", async () => {
    id = await importRoom("Third", "delete");
    assert.deepEqual(await list(), ["[Third]"]);
    assert.equal(running.size, 0);
  });

  void test("a game that is still being made is stopped", async () => {
    const open = (name: string): Promise<Response> =>
      admin.send("POST", "/rooms/lobby", {
        name,
        gamesPerPlayer: 1,
        previous: "keep",
      });
    await open("Lobby");
    const { id: lobby }: RoomDetails = await player.room();
    await player.send("POST", `/rooms/${lobby}/entries`, { yaml: "A" });
    const entry: number = (await player.room()).lobby?.entries[0]?.id ?? 0;
    const ready = `/rooms/${lobby}/entries/${String(entry)}/ready`;
    assert.equal(await send(player, "PUT", ready, { isReady: true }), 204);
    const generation = `/rooms/${lobby}/generation`;
    assert.equal(await send(admin, "POST", generation), 202);
    assert.ok(generations.has(lobby));
    await open("Next");
    assert.ok(!generations.has(lobby));
    assert.equal(await send(admin, "POST", `/rooms/${lobby}/open`), 204);
    const { state, lobby: again }: RoomDetails = await player.room();
    assert.equal(state, "lobby");
    assert.equal(again?.entries[0]?.isOwn, true);
  });

  void test("the list has the players and the first start", async () => {
    const find = async (roomId: string): Promise<RoomSummary> => {
      const rooms: RoomSummary[] = await admin.json("GET", "/rooms");
      const room = rooms.find((one): boolean => one.id === roomId);
      assert.ok(room);
      return room;
    };
    const { id: lobby }: RoomDetails = await player.room();
    const { players, startedAt }: RoomSummary = await find(lobby);
    assert.deepEqual(
      players.map(({ slot, name }) => [slot, name]),
      [[1, "A"]],
    );
    assert.equal(startedAt, null);

    const roomId: string = await importRoom("Dates");
    const isNew: RoomSummary = await find(roomId);
    assert.equal(isNew.startedAt, null);
    assert.deepEqual(
      isNew.players,
      GAME.players.map(({ slot, name, game }) => ({ slot, name, game })),
    );
    assert.equal((await asGateway("open")).status, 200);
    const first: string | null = (await find(roomId)).startedAt;
    assert.ok(first !== null && !Number.isNaN(Date.parse(first)));
    // Only the first one counts, however it starts.
    const restart = { action: "restart" };
    assert.equal(
      await send(admin, "POST", `/rooms/${roomId}/state`, restart),
      204,
    );
    assert.equal((await find(roomId)).startedAt, first);

    // As if it was made before starts were recorded.
    await onDatabase(
      `update room set "startedAt" = null, "isStartKnown" = false where id = $1`,
      [roomId],
    );
    assert.equal((await asGateway("open")).status, 200);
    assert.equal((await find(roomId)).startedAt, "unknown");
  });

  void test("only one is current, also when two start at once", async () => {
    await Promise.all([importRoom("Left"), importRoom("Right")]);
    const names: string[] = await list();
    assert.equal(names.filter((name) => name.startsWith("[")).length, 1);
  });

  void test("the current one can be deleted", async () => {
    const { id: current }: RoomDetails = await player.room();
    assert.equal(await send(admin, "DELETE", `/rooms/${current}`), 204);
    assert.deepEqual(await player.json("GET", "/rooms/current"), {
      room: null,
      isLocked: false,
    });
  });
});
