import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import type {
  EntryYaml,
  GameChoice,
  LobbyEntry,
  RoomDetails,
  RoomSummary,
} from "../src/contract.js";
import {
  GAME,
  generated,
  generations,
  startRunner,
  stopRunner,
} from "./fake-runner.js";
import {
  moderator,
  newUser,
  startSite,
  stopSite,
  type Visitor,
} from "./site.js";

await describe("lobbies", () => {
  let host: Visitor;
  let other: Visitor;
  let alice: Visitor;
  let bob: Visitor;
  let path: string;

  const room = (visitor: Visitor = host): Promise<RoomDetails> =>
    visitor.json("GET", path);
  const add = async (visitor: Visitor, yaml: string): Promise<number> =>
    (await visitor.send("POST", `${path}/entries`, { yaml })).status;
  const ready = async (visitor: Visitor, isReady = true): Promise<number> =>
    (await visitor.send("PUT", `${path}/ready`, { isReady })).status;
  const generate = async (visitor: Visitor = host): Promise<number> =>
    (await visitor.send("POST", `${path}/generation`)).status;
  const entry = async (name: string): Promise<LobbyEntry> => {
    const found: LobbyEntry | undefined = (await room()).lobby?.entries.find(
      (one: LobbyEntry): boolean => one.name === name,
    );
    assert.ok(found, `${name} is not in the lobby`);
    return found;
  };
  /** The API asks the runner once a second. */
  const waitForState = async (state: string): Promise<RoomDetails> => {
    for (let tries = 0; tries < 50; tries += 1) {
      const now: RoomDetails = await room();
      if (now.state === state) return now;
      await wait(100);
    }
    throw new Error(`It never was ${state}.`);
  };

  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
    host = await moderator("Host");
    other = await moderator("Other");
    [alice] = await newUser("Alice");
    [bob] = await newUser("Bob");
  });

  beforeEach(async (): Promise<void> => {
    if (path) await host.send("DELETE", path);
    const response: Response = await host.send("POST", "/rooms/lobby", {
      name: "Lobby",
      gamesPerPlayer: 2,
    });
    assert.equal(response.status, 201);
    path = `/rooms/${((await response.json()) as { id: string }).id}`;
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("only moderators and admins open one", async () => {
    const open = async (visitor: Visitor, games: number): Promise<number> =>
      (
        await visitor.send("POST", "/rooms/lobby", {
          name: "x",
          gamesPerPlayer: games,
        })
      ).status;
    assert.equal(await open(alice, 1), 403);
    assert.equal(await open(host, 0), 400);
    assert.equal(await open(host, 11), 400);
  });

  void test("the games can be listed, with their settings", async () => {
    const games: GameChoice[] = await alice.json("GET", "/games");
    assert.deepEqual(games, [
      { name: "VVVVVV", isAvailable: true, needsRom: false, isAdded: false },
      { name: "Zelda", isAvailable: false, needsRom: true, isAdded: false },
    ]);
    const { yaml }: EntryYaml = await alice.json(
      "GET",
      "/games/template?name=VVVVVV",
    );
    assert.equal(yaml, "name: Player");
  });

  void test("players add games up to the limit, with their own names", async () => {
    assert.equal(await add(alice, "bad"), 422);
    assert.equal(await add(alice, "A,B,C"), 409);
    assert.equal(await add(alice, "A,B"), 204);
    assert.equal(await add(alice, "C"), 409);
    assert.equal(await add(bob, "a"), 409);
    assert.equal(await add(bob, "P{number},P{number}"), 204);
    const [mine]: RoomSummary[] = await alice.json("GET", "/rooms");
    assert.equal(mine?.state, "lobby");
    assert.deepEqual(mine.ownSlots, ["A", "B"]);
    assert.equal(mine.playerCount, 4);
  });

  void test("only the owner and the room's moderators see settings", async () => {
    await add(alice, "A");
    const at = `${path}/entries/${String((await entry("A")).id)}`;
    const status = async (
      visitor: Visitor,
      method: string,
      body?: object,
    ): Promise<number> => (await visitor.send(method, at, body)).status;
    for (const visitor of [bob, other]) {
      assert.equal(await status(visitor, "GET"), 403);
      assert.equal(await status(visitor, "DELETE"), 403);
    }
    assert.equal(await status(host, "GET"), 200);
    // Not even they change what someone else plays.
    assert.equal(await status(host, "PUT", { yaml: "H" }), 403);
    assert.doesNotMatch(JSON.stringify(await room(bob)), /yaml/);
    assert.equal(await status(host, "DELETE"), 204);
    assert.equal(await status(alice, "GET"), 404);
  });

  void test("changed settings are no longer ready", async () => {
    await add(alice, "A");
    await add(bob, "B");
    await ready(alice);
    const { id, isReady }: LobbyEntry = await entry("A");
    assert.equal(isReady, true);
    assert.equal((await entry("B")).isReady, false);
    const change = async (yaml: string): Promise<number> =>
      (await alice.send("PUT", `${path}/entries/${String(id)}`, { yaml }))
        .status;
    assert.equal(await change("b"), 409);
    assert.equal(await change("C,D"), 409);
    assert.equal(await change("a"), 204);
    assert.equal((await entry("a")).isReady, false);
  });

  void test("a game is made once everyone is ready", async () => {
    assert.equal(await generate(), 409);
    await add(bob, "B");
    await add(alice, "A");
    await ready(alice);
    assert.equal(await generate(), 409);
    await ready(bob);
    assert.equal(await generate(alice), 403);
    assert.equal(await generate(other), 403);
    assert.equal(await generate(), 202);
    assert.deepEqual(generated.at(-1), ["B", "A"]);
    assert.equal((await room()).state, "generating");
    assert.equal(await generate(), 409);
    assert.equal(await add(alice, "C"), 409);
    assert.equal(await ready(alice, false), 409);
    const { id } = await entry("A");
    const at = `${path}/entries/${String(id)}`;
    assert.equal((await alice.send("DELETE", at)).status, 409);

    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    const made: RoomDetails = await waitForState("sleeping");
    assert.equal(made.lobby, null);
    assert.deepEqual(
      made.players.map(({ account }) => account?.username),
      ["Bob", "Alice"],
    );
    assert.equal(generations.size, 0);
  });

  void test("a room without a game can't be started", async () => {
    for (const [method, part, body] of [
      ["POST", "/state", { action: "start" }],
      ["POST", "/command", { command: "/help" }],
      ["POST", "/backups", undefined],
    ] as const) {
      const { status } = await host.send(method, `${path}${part}`, body);
      assert.equal(status, 409, part);
    }
  });

  void test("the lobby opens again when it fails", async () => {
    await add(alice, "A");
    await ready(alice);
    await generate();
    generations.set(path.split("/")[2] ?? "", {
      state: "failed",
      problem: "Impossible.",
      log: "Filling",
    });
    const { lobby }: RoomDetails = await waitForState("lobby");
    assert.equal(lobby?.problem, "Impossible.");
    assert.equal(lobby.log, "Filling");
    assert.equal((await room(alice)).lobby?.log, null);
    assert.equal(lobby.entries.length, 1);

    // Such as after the runner restarted.
    await generate();
    generations.clear();
    const again: RoomDetails = await waitForState("lobby");
    assert.match(again.lobby?.problem ?? "", /interrupted/);
  });

  void test("a moderator can stop it, and try again", async () => {
    await add(alice, "A");
    await ready(alice);
    await generate();
    assert.equal(
      (await alice.send("DELETE", `${path}/generation`)).status,
      403,
    );
    assert.equal((await host.send("DELETE", `${path}/generation`)).status, 204);
    assert.match((await room()).lobby?.problem ?? "", /stopped it/);
    assert.equal(await generate(), 202);
    await wait(1200);
    assert.equal((await room()).state, "generating");
  });
});
