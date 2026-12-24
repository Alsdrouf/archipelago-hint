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
  ACTIVITY,
  GAME,
  generated,
  generations,
  slotHashes,
  started,
  startRunner,
  stopRunner,
} from "./fake-runner.js";
import { Visitor, admin, startSite, stopSite } from "./site.js";

await describe("lobbies", () => {
  let alice: Visitor;
  let bob: Visitor;
  let path: string;

  const add = async (visitor: Visitor, yaml: string): Promise<number> =>
    (await visitor.send("POST", `${path}/entries`, { yaml })).status;
  const entry = async (
    name: string,
    visitor: Visitor = admin,
  ): Promise<LobbyEntry> => {
    const found: LobbyEntry | undefined = (
      await visitor.room()
    ).lobby?.entries.find((one: LobbyEntry): boolean => one.name === name);
    assert.ok(found, `${name} is not in the lobby`);
    return found;
  };
  const pathOf = async (name: string): Promise<string> =>
    `${path}/entries/${String((await entry(name)).id)}`;
  const ready = async (
    visitor: Visitor,
    name: string,
    isReady = true,
  ): Promise<number> =>
    (await visitor.send("PUT", `${await pathOf(name)}/ready`, { isReady }))
      .status;
  const generate = async (visitor: Visitor = admin): Promise<number> =>
    (await visitor.send("POST", `${path}/generation`)).status;
  /** The API asks the runner once a second. */
  const waitForState = async (state: string): Promise<RoomDetails> => {
    for (let tries = 0; tries < 50; tries += 1) {
      const now: RoomDetails = await admin.room();
      if (now.state === state) return now;
      await wait(100);
    }
    throw new Error(`It never was ${state}.`);
  };
  const open = (body: object = {}): Promise<Response> =>
    admin.send("POST", "/rooms/lobby", {
      name: "Lobby",
      gamesPerPlayer: 2,
      previous: "delete",
      ...body,
    });

  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
  });

  beforeEach(async (): Promise<void> => {
    alice = new Visitor();
    bob = new Visitor();
    const response: Response = await open();
    assert.equal(response.status, 201);
    path = `/rooms/${((await response.json()) as { id: string }).id}`;
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("what the admin fills in is checked", async () => {
    for (const body of [
      { gamesPerPlayer: 0 },
      { gamesPerPlayer: 11 },
      { previous: "x" },
      { name: " " },
    ]) {
      assert.equal((await open(body)).status, 400, JSON.stringify(body));
    }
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

  void test("a browser is remembered once it adds something", async () => {
    await alice.room();
    assert.equal(alice.cookies.size, 0);
    const response: Response = await alice.send("POST", `${path}/entries`, {
      yaml: "A",
    });
    const [cookie = ""]: string[] = response.headers.getSetCookie();
    assert.match(cookie, /^archipelago-hint\.player=[\w-]{43};/);
    for (const part of [/HttpOnly/, /; Secure/, /SameSite=Lax/]) {
      assert.match(cookie, part);
    }
    // What the others see must not let them act as this browser.
    const [value = ""]: string[] = [...alice.cookies.values()];
    assert.ok(!JSON.stringify(await bob.room()).includes(value));
    await add(alice, "B");
    assert.deepEqual([...alice.cookies.values()], [value]);

    const guess: Visitor = new Visitor();
    guess.cookies.set("archipelago-hint.player", "");
    await guess.send("POST", `${path}/entries`, { yaml: "C" });
    assert.equal((await entry("C", new Visitor())).isOwn, false);
    assert.equal((await entry("C", guess)).isOwn, true);
  });

  void test("the limit is not for the admin", async () => {
    const names: string[] = ["A", "B", "C", "D"];
    for (const name of names) assert.equal(await add(admin, name), 204);
    assert.equal(await add(admin, "A"), 409);
    assert.deepEqual(
      (await admin.room()).lobby?.entries.map((one) => [one.name, one.isOwn]),
      names.map((name) => [name, true]),
    );
    assert.equal(await add(alice, "E,F,G"), 409);
    assert.equal(await add(alice, "E,F"), 204);
  });

  void test("players add games up to the limit, with their own names", async () => {
    assert.equal(await add(alice, "bad"), 422);
    assert.equal(await add(alice, "A,B,C"), 409);
    assert.equal(await add(alice, "A,B"), 204);
    assert.equal(await add(alice, "C"), 409);
    assert.equal(await add(bob, "a"), 409);
    assert.equal(await add(bob, "P{number},P{number}"), 204);
    const { lobby }: RoomDetails = await alice.room();
    assert.deepEqual(
      lobby?.entries.map(({ isOwn }: LobbyEntry): boolean => isOwn),
      [true, true, false, false],
    );
  });

  void test("only their own browser and the admin change settings", async () => {
    await add(alice, "A");
    await add(bob, "B");
    const at: string = await pathOf("A");
    const status = async (
      visitor: Visitor,
      method: string,
      to: string = at,
      body?: object,
    ): Promise<number> => (await visitor.send(method, to, body)).status;
    for (const visitor of [bob, new Visitor()]) {
      assert.equal(await status(visitor, "GET"), 403);
      assert.equal(await status(visitor, "PUT", at, { yaml: "X" }), 403);
      assert.equal(await status(visitor, "DELETE"), 403);
      assert.equal(await ready(visitor, "A"), 403);
    }
    assert.doesNotMatch(JSON.stringify(await bob.room()), /yaml|playerId/);
    assert.equal(await status(alice, "GET"), 200);
    assert.equal(await status(admin, "GET"), 200);
    assert.equal(await status(admin, "PUT", at, { yaml: "Fixed" }), 204);
    // They stay the player's.
    assert.equal((await entry("Fixed", alice)).isOwn, true);
    assert.equal(await ready(admin, "Fixed"), 204);
    assert.equal(await status(admin, "DELETE"), 204);
    assert.equal(await status(alice, "GET"), 404);
  });

  void test("changed settings are no longer ready", async () => {
    await add(alice, "A");
    await add(bob, "B");
    await ready(alice, "A");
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

  void test("nobody can keep the website busy with checks", async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 41; index += 1) {
      statuses.push(await add(alice, "bad"));
    }
    assert.equal(statuses[39], 422);
    assert.equal(statuses[40], 429);
    // Without cookies it is still the same address, others can go on.
    alice.cookies.clear();
    assert.equal(await add(alice, "A"), 429);
    assert.equal(await add(bob, "B"), 204);
  });

  void test("a game is made once everyone is ready", async () => {
    assert.equal(await generate(), 409);
    await add(bob, "B");
    await add(alice, "A");
    await ready(alice, "A");
    assert.equal(await generate(), 409);
    await ready(bob, "B");
    assert.equal(await generate(alice), 401);
    assert.equal(await generate(), 202);
    assert.deepEqual(generated.at(-1), ["B", "A"]);
    assert.equal((await alice.room()).state, "generating");
    assert.equal(await generate(), 409);
    assert.equal(await add(alice, "C"), 409);
    assert.equal(await ready(alice, "A", false), 409);
    const at: string = await pathOf("A");
    assert.equal((await alice.send("DELETE", at)).status, 409);

    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    const made: RoomDetails = await waitForState("sleeping");
    assert.equal(made.lobby, null);
    // The slots are in the order in which they were added.
    for (const [visitor, own] of [
      [bob, [true, false]],
      [alice, [false, true]],
      [new Visitor(), [false, false]],
    ] as const) {
      const { players }: RoomDetails = await visitor.room();
      assert.deepEqual(
        players.map(({ isOwn }): boolean => isOwn),
        own,
      );
      // Their settings can still be read, but not those of others.
      assert.deepEqual(
        players.map(({ settingsId }): boolean => settingsId !== null),
        own,
      );
      for (const [index, { settingsId }] of players.entries()) {
        if (settingsId === null) continue;
        const { yaml }: EntryYaml = await visitor.json(
          "GET",
          `${path}/entries/${String(settingsId)}`,
        );
        assert.equal(yaml, ["B", "A"][index]);
      }
    }
    const { players: all }: RoomDetails = await admin.room();
    const ids: string[] = all.map(({ settingsId }) => String(settingsId));
    assert.ok(!ids.includes("null"));
    const stolen: Response = await alice.send(
      "GET",
      `${path}/entries/${ids[0] ?? ""}`,
    );
    assert.equal(stolen.status, 403);
    assert.equal(generations.size, 0);
  });

  void test("players can set a password, if the admin wants that", async () => {
    await add(bob, "B");
    await add(alice, "A");
    await ready(bob, "B");
    await ready(alice, "A");
    await generate();
    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    const made: RoomDetails = await waitForState("sleeping");
    assert.equal(made.slotPasswords, false);
    const set = async (
      visitor: Visitor,
      slot: number,
      password: string | null,
    ): Promise<number> => {
      const { status } = await visitor.send(
        "PUT",
        `${path}/players/${String(slot)}/password`,
        { password },
      );
      return status;
    };
    const locked = async (): Promise<boolean[]> =>
      (await new Visitor().room()).players.map((one) => one.hasPassword);
    const start = async (action: string): Promise<unknown> => {
      await admin.send("POST", `${path}/state`, { action });
      return started.at(-1);
    };

    assert.equal(await set(alice, 2, "alice's own"), 409);
    const change = async (slotPasswords: boolean): Promise<void> => {
      const { management } = await admin.room();
      const settings = { ...management?.settings, slotPasswords };
      const { status } = await admin.send("PATCH", path, { settings });
      assert.equal(status, 204);
    };
    await change(true);
    assert.equal(await set(alice, 1, "not hers"), 403);
    assert.equal(await set(new Visitor(), 2, "nobody"), 403);
    assert.equal(await set(alice, 3, "nobody"), 404);
    assert.equal(await set(alice, 2, "abc"), 400);
    assert.equal(await set(alice, 2, "alice's own"), 200);
    assert.deepEqual(await locked(), [false, true]);

    // Only a hash leaves the API, which the room gets now and at each start.
    const hash = slotHashes.at(-1) ?? "";
    assert.match(hash, /^[\w-]{22}:[\w-]{43}$/);
    assert.deepEqual(await start("start"), { 2: hash });
    for (const visitor of [alice, admin]) {
      assert.ok(!JSON.stringify(await visitor.room()).includes(hash));
    }

    // Without it when it is turned off, and with it again after.
    await change(false);
    assert.deepEqual(await locked(), [false, false]);
    assert.deepEqual(await start("restart"), {});
    await change(true);
    assert.deepEqual(await start("restart"), { 2: hash });

    assert.equal(await set(admin, 1, "for bob"), 200);
    assert.equal(await set(bob, 1, null), 200);
    assert.equal(await set(admin, 2, null), 200);
    assert.equal(slotHashes.at(-1), null);
    assert.deepEqual(await locked(), [false, false]);
    assert.deepEqual(await start("restart"), {});
  });

  void test("a password can already be set in the lobby", async () => {
    const send = async (
      visitor: Visitor,
      yaml: string,
      password?: string | null,
    ): Promise<number> =>
      (await visitor.send("POST", `${path}/entries`, { yaml, password }))
        .status;
    const change = async (
      visitor: Visitor,
      name: string,
      password: string | null | undefined,
    ): Promise<number> =>
      (await visitor.send("PUT", await pathOf(name), { yaml: name, password }))
        .status;
    const locked = async (): Promise<boolean[] | undefined> =>
      (await new Visitor().room()).lobby?.entries.map((one) => one.hasPassword);
    assert.equal(await send(bob, "B", "not here"), 409);

    const response: Response = await open({ slotPasswords: true });
    path = `/rooms/${((await response.json()) as { id: string }).id}`;
    assert.equal(await send(bob, "B", "abc"), 400);
    assert.equal(await send(bob, "B"), 204);
    assert.equal(await send(alice, "A", "alice's own"), 204);
    assert.deepEqual(await locked(), [false, true]);
    // It stays with other settings, and only its owner can change it.
    assert.equal(await change(alice, "A", undefined), 204);
    assert.deepEqual(await locked(), [false, true]);
    assert.equal(await change(bob, "A", "stolen"), 403);
    assert.equal(await change(alice, "A", null), 204);
    assert.deepEqual(await locked(), [false, false]);
    assert.equal(await change(alice, "A", "alice's own"), 204);
    assert.ok(!JSON.stringify(await admin.room()).includes("Hash"));

    // Without sending the settings again, so they stay ready.
    const lock = async (
      visitor: Visitor,
      password: string | null,
      current?: string,
    ): Promise<number> =>
      (
        await visitor.send("PUT", `${await pathOf("A")}/password`, {
          password,
          current,
        })
      ).status;
    await ready(alice, "A");
    assert.equal(await lock(bob, null), 403);
    assert.equal(await lock(alice, null), 204);
    assert.deepEqual(await locked(), [false, false]);
    assert.equal(await lock(alice, "abc"), 400);
    assert.equal(await lock(alice, "alice's own"), 204);
    assert.deepEqual(await locked(), [false, true]);
    assert.equal((await entry("A")).isReady, true);
    // Another browser of hers has to know it.
    const phone: Visitor = new Visitor();
    assert.equal(await lock(phone, "from my phone"), 403);
    assert.equal(await lock(phone, "from my phone", "a guess"), 403);
    assert.equal(await lock(phone, "from my phone", "alice's own"), 204);
    assert.equal(await lock(phone, "again", "alice's own"), 403);
    // Bob has none yet, so there is nothing to know.
    const other = `${await pathOf("B")}/password`;
    const { status: unknown } = await phone.send("PUT", other, {
      password: "stolen",
      current: "",
    });
    assert.equal(unknown, 403);

    // The slot gets it with the game.
    await ready(bob, "B");
    await ready(alice, "A");
    await generate();
    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    const { players }: RoomDetails = await waitForState("sleeping");
    assert.deepEqual(
      players.map(({ hasPassword }): boolean => hasPassword),
      [false, true],
    );
    await admin.send("POST", `${path}/state`, { action: "start" });
    assert.deepEqual(Object.keys(started.at(-1) ?? {}), ["2"]);

    // Back in the lobby, they are as they were last.
    const { status } = await bob.send("PUT", `${path}/players/1/password`, {
      password: "bob's own",
    });
    assert.equal(status, 200);
    const changeSlot = async (
      visitor: Visitor,
      password: string | null,
      current?: string,
    ): Promise<number> =>
      (
        await visitor.send("PUT", `${path}/players/2/password`, {
          password,
          current,
        })
      ).status;
    assert.equal(await changeSlot(phone, null), 403);
    assert.equal(await changeSlot(phone, null, "alice's own"), 403);
    assert.equal(await changeSlot(phone, "newest", "from my phone"), 200);
    assert.equal(await changeSlot(alice, null), 200);
    const back: Response = await admin.send("POST", `${path}/lobby`, {
      previous: "delete",
    });
    assert.equal(back.status, 201);
    assert.deepEqual(await locked(), [true, false]);
  });

  void test("the admin can set a password without the option", async () => {
    await add(bob, "B");
    await add(alice, "A");
    const set = async (visitor: Visitor, password: string): Promise<number> =>
      (await visitor.send("PUT", await pathOf("A"), { yaml: "A", password }))
        .status;
    assert.equal(await set(alice, "alice's own"), 409);
    assert.equal(await set(admin, "from the admin"), 204);
    // Which they can't undo.
    const at: string = await pathOf("A");
    const undo = { yaml: "A", password: null };
    assert.equal((await alice.send("PUT", at, undo)).status, 409);
    assert.equal(
      (await alice.send("PUT", `${at}/password`, { password: null })).status,
      409,
    );
    assert.equal((await entry("A", alice)).hasPassword, true);
    await ready(alice, "A");
    await ready(bob, "B");
    await generate();
    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    await waitForState("sleeping");
    const slotsAtStart = async (): Promise<string[]> => {
      await admin.send("POST", `${path}/state`, { action: "restart" });
      return Object.keys(started.at(-1) ?? {});
    };
    assert.deepEqual(await slotsAtStart(), ["2"]);
    const change = (visitor: Visitor, slot: number): Promise<Response> =>
      visitor.send("PUT", `${path}/players/${String(slot)}/password`, {
        password: "another one",
      });
    assert.equal((await change(alice, 2)).status, 409);
    assert.equal((await change(admin, 1)).status, 200);
    assert.deepEqual(await slotsAtStart(), ["1", "2"]);
    await admin.send("POST", `${path}/lobby`, { previous: "delete" });
    const { lobby }: RoomDetails = await admin.room();
    assert.ok(lobby?.entries.every((one): boolean => one.hasPassword));
  });

  void test("a room with a password says nothing before it", async () => {
    const unlock = async (
      visitor: Visitor,
      password: string,
    ): Promise<number> =>
      (await visitor.send("POST", "/rooms/current/unlock", { password }))
        .status;
    const setPassword = async (password: string): Promise<void> => {
      const { management }: RoomDetails = await admin.room();
      const { ok }: Response = await admin.send("PATCH", path, {
        settings: { ...management?.settings, password },
      });
      assert.ok(ok);
    };
    const LOCKED = { room: null, isLocked: true };
    const current = (visitor: Visitor): Promise<unknown> =>
      visitor.json("GET", "/rooms/current");
    await add(alice, "A");
    await ready(alice, "A");
    const at: string = await pathOf("A");
    await setPassword("for friends");

    // Also for those who were there before.
    const stranger: Visitor = new Visitor();
    for (const visitor of [alice, stranger]) {
      assert.deepEqual(await current(visitor), LOCKED);
      for (const [method, route, body] of [
        ["POST", `${path}/entries`, { yaml: "X" }],
        ["GET", at],
        ["PUT", at, { yaml: "X" }],
        ["DELETE", at],
        ["PUT", `${at}/ready`, { isReady: false }],
        ["PUT", `${at}/password`, { password: null }],
        ["PUT", `${path}/players/1/password`, { password: null }],
        ["GET", `${path}/reachable`],
        ["GET", `${path}/files/any.zip`],
      ] as const) {
        const response: Response = await visitor.send(method, route, body);
        assert.equal(response.status, 403, `${method} ${route}`);
        assert.match(await response.text(), /password of the room first/);
      }
      assert.equal((await visitor.send("GET", "/games")).status, 200);
    }
    assert.equal(await unlock(stranger, "a guess"), 403);
    assert.deepEqual(await current(stranger), LOCKED);

    // Afterwards it is as before, but for the password itself.
    assert.equal(await unlock(alice, "for friends"), 204);
    const room: RoomDetails = await alice.room();
    assert.equal(room.hasPassword, true);
    assert.equal(room.lobby?.entries[0]?.isOwn, true);
    assert.ok(!JSON.stringify(room).includes("for friends"));
    assert.equal((await alice.send("GET", at)).status, 200);
    const { management }: RoomDetails = await admin.room();
    assert.equal(management?.settings.password, "for friends");

    // It goes on with the game, and stops with another password.
    await generate();
    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    await waitForState("sleeping");
    assert.equal((await alice.room()).players.length, 2);
    assert.deepEqual(await current(stranger), LOCKED);
    await setPassword("another one");
    assert.deepEqual(await current(alice), LOCKED);
    await setPassword("");
    assert.equal((await stranger.room()).hasPassword, false);
  });

  void test("a room without a password isn't locked", async () => {
    const stranger: Visitor = new Visitor();
    const isOpen = async (): Promise<void> => {
      assert.equal((await stranger.room()).hasPassword, false);
      const response: Response = await stranger.send(
        "GET",
        `${path}/entries/0`,
      );
      // Not there, rather than not allowed.
      assert.equal(response.status, 404);
    };
    await isOpen();
    const { status } = await stranger.send("POST", "/rooms/current/unlock", {
      password: "",
    });
    assert.equal(status, 204);
    assert.equal(stranger.cookies.size, 0);

    const { management }: RoomDetails = await admin.room();
    for (const password of ["for friends", ""]) {
      await admin.send("PATCH", path, {
        settings: { ...management?.settings, password },
      });
    }
    await isOpen();
    assert.equal(await add(stranger, "S"), 204);
  });

  void test("the password of a room can't be guessed", async () => {
    const { management }: RoomDetails = await admin.room();
    await admin.send("PATCH", path, {
      settings: { ...management?.settings, password: "for friends" },
    });
    const statuses: number[] = [];
    for (let tries = 0; tries < 11; tries += 1) {
      const { status } = await bob.send("POST", "/rooms/current/unlock", {
        password: `guess ${String(tries)}`,
      });
      statuses.push(status);
    }
    assert.deepEqual(statuses.slice(-2), [403, 429]);
  });

  void test("the password of a slot can't be guessed", async () => {
    const response: Response = await open({ slotPasswords: true });
    path = `/rooms/${((await response.json()) as { id: string }).id}`;
    await alice.send("POST", `${path}/entries`, {
      yaml: "A",
      password: "alice's own",
    });
    const at = `${await pathOf("A")}/password`;
    const statuses: number[] = [];
    for (let tries = 0; tries < 12; tries += 1) {
      const { status } = await bob.send("PUT", at, {
        password: null,
        current: `guess ${String(tries)}`,
      });
      statuses.push(status);
    }
    assert.equal(statuses.at(-1), 429);
    // Alice isn't held up by that.
    const { status } = await alice.send("PUT", at, { password: null });
    assert.equal(status, 204);
  });

  void test("a room without a game can't be started", async () => {
    for (const [method, part, body] of [
      ["POST", "/state", { action: "start" }],
      ["POST", "/command", { command: "/help" }],
      ["POST", "/backups", undefined],
    ] as const) {
      const { status } = await admin.send(method, `${path}${part}`, body);
      assert.equal(status, 409, part);
    }
  });

  void test("the lobby opens again when it fails", async () => {
    await add(alice, "A");
    await ready(alice, "A");
    await generate();
    generations.set(path.split("/")[2] ?? "", {
      state: "failed",
      problem: "Impossible.",
      log: "Filling",
    });
    const { lobby }: RoomDetails = await waitForState("lobby");
    assert.equal(lobby?.problem, "Impossible.");
    assert.equal(lobby.log, "Filling");
    assert.equal((await alice.room()).lobby?.log, null);
    assert.equal(lobby.entries.length, 1);

    // Such as after the runner restarted.
    await generate();
    generations.clear();
    const again: RoomDetails = await waitForState("lobby");
    assert.match(again.lobby?.problem ?? "", /interrupted/);
  });

  void test("the admin can go on without waiting for someone", async () => {
    await add(alice, "A");
    await add(bob, "B");
    await ready(alice, "A");
    const at = `${path}/generation`;
    const start = async (
      notReady: unknown,
      visitor: Visitor = admin,
    ): Promise<number> => (await visitor.send("POST", at, { notReady })).status;
    const { id: a }: LobbyEntry = await entry("A");
    const { id: b }: LobbyEntry = await entry("B");
    assert.equal(await start([b], alice), 401);
    assert.equal(await start("all"), 400);
    // Someone who wasn't in the warning still has to be waited for.
    assert.equal(await start([a]), 409);
    assert.equal(await start([b]), 202);
    assert.deepEqual(generated.at(-1), ["A", "B"]);
  });

  void test("the admin can stop it, and try again", async () => {
    await add(alice, "A");
    await ready(alice, "A");
    await generate();
    const at = `${path}/generation`;
    assert.equal((await alice.send("DELETE", at)).status, 401);
    assert.equal((await admin.send("DELETE", at)).status, 204);
    assert.match((await admin.room()).lobby?.problem ?? "", /stopped it/);
    assert.equal(await generate(), 202);
    await wait(1200);
    assert.equal((await admin.room()).state, "generating");
  });

  void test("a finished game can go back to its lobby", async () => {
    await add(alice, "A");
    await add(bob, "B");
    await ready(alice, "A");
    const { id: b }: LobbyEntry = await entry("B");
    const oldPath: string = path;
    const back = (visitor: Visitor, body: object): Promise<Response> =>
      visitor.send("POST", `${path}/lobby`, body);
    assert.equal((await back(admin, { previous: "keep" })).status, 409);
    await admin.send("POST", `${path}/generation`, { notReady: [b] });
    generations.set(path.split("/")[2] ?? "", { state: "done", game: GAME });
    await waitForState("sleeping");

    assert.equal((await back(alice, { previous: "keep" })).status, 401);
    assert.equal((await back(admin, {})).status, 400);
    const response: Response = await back(admin, { previous: "keep" });
    assert.equal(response.status, 201);
    const { id } = (await response.json()) as { id: string };
    path = `/rooms/${id}`;
    const { state, name, players, lobby }: RoomDetails = await alice.room();
    assert.deepEqual([state, name, players], ["lobby", "Lobby", []]);
    assert.deepEqual(
      lobby?.entries.map((one) => [one.name, one.isReady, one.isOwn]),
      [
        ["A", true, true],
        ["B", false, false],
      ],
    );
    // Only their own can change, and the others stay.
    const change = async (visitor: Visitor): Promise<number> =>
      (await visitor.send("PUT", await pathOf("B"), { yaml: "C" })).status;
    assert.equal(await change(alice), 403);
    assert.equal(await change(bob), 204);
    await ready(bob, "C");
    assert.equal(await generate(), 202);
    assert.deepEqual(generated.at(-1), ["A", "C"]);

    // The admin can look at the kept one, and nobody else.
    const details: RoomDetails = await admin.json("GET", `${oldPath}/details`);
    assert.equal(details.players.length, 2);
    const oldEntry = details.players[0]?.settingsId;
    const file = details.players.flatMap(({ files }) => files)[0]?.name ?? "";
    assert.deepEqual(await admin.json("GET", `${oldPath}/progress`), {
      players: { 1: ACTIVITY },
    });
    for (const [part, status] of [
      ["details", 401],
      ["progress", 401],
      [`entries/${String(oldEntry)}`, 404],
      [`files/${file}`, 404],
    ] as const) {
      const at = `${oldPath}/${part}`;
      assert.equal((await admin.send("GET", at)).status, 200, part);
      assert.equal((await alice.send("GET", at)).status, status, part);
    }
    // An entry only belongs to its own room.
    const wrong = `${path}/entries/${String(oldEntry)}`;
    assert.equal((await admin.send("GET", wrong)).status, 404);

    // The game that was kept is as it was.
    assert.equal((await admin.send("POST", `${oldPath}/open`)).status, 204);
    const kept: RoomDetails = await bob.room();
    assert.equal(kept.players.length, 2);
    assert.equal(kept.players.filter(({ isOwn }) => isOwn).length, 1);

    path = oldPath;
    assert.equal((await back(admin, { previous: "delete" })).status, 201);
    const rooms: RoomSummary[] = await admin.json("GET", "/rooms");
    assert.ok(!rooms.some((room) => oldPath.endsWith(room.id)));
  });

  void test("other websites can't add settings for someone", async () => {
    for (const origin of ["https://evil.example", null]) {
      const { status } = await alice.send(
        "POST",
        `${path}/entries`,
        { yaml: "A" },
        origin,
      );
      assert.equal(status, 403);
    }
  });
});
