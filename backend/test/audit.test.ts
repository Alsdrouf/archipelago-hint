import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { hidePasswords } from "../src/audit/hide-passwords.js";
import {
  AUDIT_KINDS,
  AUDIT_PROBLEMS,
  type AuditEntry,
  type AuditKind,
  type AuditQuery,
  type AuditResponse,
  type AuditSubject,
  type RoomDetails,
} from "../src/contract.js";
import { AuditService } from "../src/audit/audit.service.js";
import { ProblemWatch } from "../src/audit/problem-watch.service.js";
import { openDatabase } from "../src/database/database.js";
import { RunnerClient } from "../src/rooms/runner-client.js";
import { describeBrowser } from "../src/shared/describe-browser.js";
import {
  crashes,
  events,
  problems,
  startRunner,
  stopRunner,
} from "./fake-runner.js";
import {
  Visitor,
  admin,
  config,
  onDatabase,
  startSite,
  stopSite,
} from "./site.js";

await describe("log of the admin", () => {
  const player: Visitor = new Visitor();
  let runnerUrl = "";

  const search = (query: AuditQuery, path = "/audit"): Promise<AuditResponse> =>
    admin.json(
      "GET",
      `${path}?query=${encodeURIComponent(JSON.stringify(query))}`,
    );
  const list = (kind?: AuditKind, text = ""): Promise<AuditResponse> =>
    search({
      all: [...(kind ? [{ actions: [...AUDIT_KINDS[kind]] }] : []), { text }],
    });
  const findText = (text: string): Promise<AuditResponse> =>
    list(undefined, text);
  /** The latest ones, the newest last, without what changes each time. */
  const latest = async (count: number): Promise<string[]> =>
    (await list()).entries
      .slice(0, count)
      .reverse()
      .map(({ actor, action, target, detail }: AuditEntry): string =>
        [actor, action, target, detail ?? "-"].join("|"),
      );
  const send = async (
    visitor: Visitor,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<void> => {
    const { ok, status } = await visitor.send(method, path, body);
    assert.ok(ok, `${method} ${path}: ${String(status)}`);
  };

  before(async (): Promise<void> => {
    runnerUrl = await startRunner();
    await startSite({ runnerUrl });
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("only the admin sees it", async () => {
    assert.equal((await player.send("GET", "/audit")).status, 401);
  });

  void test("has what happens to rooms, without passwords", async () => {
    const response: Response = await admin.send(
      "POST",
      "/rooms?name=First&previous=keep",
    );
    const { id } = (await response.json()) as { id: string };
    await send(admin, "PATCH", `/rooms/${id}`, {
      name: "Second",
      settings: {
        password: "hunter2",
        hintCost: 10,
        releaseMode: "auto",
        collectMode: "auto",
        remainingMode: "goal",
      },
    });
    await send(admin, "POST", `/rooms/${id}/state`, { action: "stop" });
    await send(admin, "POST", "/rooms/lobby", {
      name: "Third",
      gamesPerPlayer: 1,
      previous: "delete",
    });
    assert.deepEqual(await latest(5), [
      "admin|room.import|First|-",
      "admin|room.change|Second|Was First, Server settings",
      "admin|room.stop|Second|-",
      "admin|room.delete|Second|-",
      "admin|room.create|Third|-",
    ]);
  });

  void test("has what players do with their settings", async () => {
    const { id } = await admin.room();
    const path = `/rooms/${id}/entries`;
    await send(player, "POST", path, { yaml: "Alice" });
    const entry = (await player.room()).lobby?.entries[0]?.id ?? 0;
    await send(player, "PUT", `${path}/${String(entry)}`, { yaml: "Bob" });
    await send(admin, "DELETE", `${path}/${String(entry)}`);
    assert.deepEqual(await latest(3), [
      "player|player.add|Alice|VVVVVV",
      "player|player.change|Bob|Was Alice",
      "admin|player.remove|Bob|VVVVVV",
    ]);
  });

  void test("has the added games, and what the admin decided", async () => {
    for (const isApproved of [false, true]) {
      const response: Response = await player.send(
        "POST",
        "/apworlds",
        "logged",
      );
      const { id } = (await response.json()) as { id: string };
      await send(admin, "POST", `/apworlds/${id}/decision`, {
        isApproved,
        ...(!isApproved && { note: "Too old" }),
      });
      if (isApproved) await send(admin, "DELETE", `/apworlds/${id}`);
    }
    await send(admin, "DELETE", "/roms/zelda.rom");
    assert.deepEqual(await latest(6), [
      "player|apworld.add|logged.apworld|Version 1.0.0",
      "admin|apworld.refuse|logged.apworld|Too old",
      "player|apworld.add|logged.apworld|Version 1.0.0",
      "admin|apworld.approve|logged.apworld|Version 1.0.0",
      "admin|apworld.remove|logged.apworld|-",
      "admin|rom.remove|zelda.rom|-",
    ]);
  });

  void test("leads to what is still there", async () => {
    const find = async (
      action: string,
      target: string,
    ): Promise<AuditEntry> => {
      const { entries } = await findText(target);
      const entry = entries.find((one): boolean => one.action === action);
      assert.ok(entry, `${action} ${target}`);
      return entry;
    };
    const open = ({ id }: AuditEntry): Promise<AuditSubject> =>
      admin.json("GET", `/audit/${String(id)}/subject`);
    const statusOf = async ({ id }: AuditEntry): Promise<number> =>
      (await admin.send("GET", `/audit/${String(id)}/subject`)).status;

    // Renamed, and then deleted.
    for (const [action, name] of [
      ["room.import", "First"],
      ["room.stop", "Second"],
      ["room.delete", "Second"],
    ] as const) {
      const entry: AuditEntry = await find(action, name);
      assert.equal(entry.subject, "deleted");
      assert.equal(await statusOf(entry), 404);
    }
    const created: AuditEntry = await find("room.create", "Third");
    assert.equal(created.subject, "there");
    const room: AuditSubject = await open(created);
    assert.ok(room.type === "room" && room.room.name === "Third");

    const { id } = await admin.room();
    const path = `/rooms/${id}/entries`;
    await send(player, "POST", path, { yaml: "Carol" });
    const settings: AuditEntry = await find("player.add", "Carol");
    assert.equal(settings.subject, "there");
    assert.deepEqual(await open(settings), {
      type: "settings",
      name: "Carol",
      game: "VVVVVV",
      yaml: "Carol",
      roomName: "Third",
    });
    const entryId = (await player.room()).lobby?.entries[0]?.id ?? 0;
    await send(player, "DELETE", `${path}/${String(entryId)}`);
    assert.equal((await find("player.add", "Carol")).subject, "deleted");

    const refused: AuditEntry = await find("apworld.refuse", "logged");
    assert.equal(refused.subject, "there");
    const file: AuditSubject = await open(refused);
    assert.ok(file.type === "apworld" && file.apworld.state === "refused");
    assert.equal((await find("apworld.approve", "logged")).subject, "deleted");

    const rom: AuditEntry = await find("rom.remove", "zelda.rom");
    assert.equal(rom.subject, null);
    assert.equal(await statusOf(rom), 404);
    const secret = `/audit/${String(created.id)}/subject`;
    assert.equal((await player.send("GET", secret)).status, 401);
  });

  void test("filters can be combined", async () => {
    const count = async (query: AuditQuery): Promise<number> =>
      (await search(query)).total;
    const all = await count({ all: [] });
    assert.ok(all > 0);
    assert.equal(await count({ who: "Any" }), all);
    assert.equal(await count({ some: [] }), 0);
    const byAdmin = await count({ who: "admin" });
    assert.ok(byAdmin > 0 && byAdmin < all);
    // Also of those without a detail.
    for (const query of [{ who: "admin" }, { detail: "a" }, { text: "a" }]) {
      const rest = await count({ not: query });
      assert.equal((await count(query)) + rest, all, JSON.stringify(query));
    }
    assert.equal(
      await count({ some: [{ who: "admin" }, { not: { who: "admin" } }] }),
      all,
    );
    for (const wrong of [
      '{"who":1}',
      '{"actions":["x"]}',
      '{"all":[],"x":1}',
      "[]",
      `{"text":"${"a".repeat(8000)}"}`,
    ]) {
      const path = `/audit?query=${encodeURIComponent(wrong)}`;
      assert.equal((await admin.send("GET", path)).status, 400, wrong);
    }
  });

  void test("can be searched and filtered", async () => {
    const { entries, total } = await list("games", "LOGGED");
    assert.equal(total, 5);
    assert.ok(entries.every(({ action }) => action.startsWith("apworld.")));
    assert.equal((await findText("%")).total, 0);
    assert.equal((await admin.send("GET", "/audit?query=x")).status, 400);
  });

  void test("forgets what is older than half a year", async () => {
    await onDatabase(
      `update audit set "createdAt" = now() - interval '181 days' where target = 'zelda.rom'`,
    );
    await send(admin, "DELETE", "/roms/other.rom");
    assert.equal((await findText("zelda.rom")).total, 0);
    assert.ok((await list()).total > 0);
  });

  void test("has who signs in, and counts who fails to", async () => {
    const stranger: Visitor = new Visitor("198.51.100.7");
    for (let tries = 0; tries < 3; tries += 1) {
      await stranger.signIn("wrong-password");
    }
    await stranger.signIn();
    const { entries } = await list("security", "198.51.100.7");
    assert.deepEqual(
      entries.map(({ actor, action, count }) => [actor, action, count]),
      [
        ["admin", "sign-in", 1],
        ["visitor", "sign-in.failed", 3],
      ],
    );
    assert.ok(!JSON.stringify(entries).includes("wrong-password"));
    const wrong: Response = await stranger.send(
      "POST",
      "/auth/two-factor/disable",
      { password: "wrong-password" },
    );
    assert.equal(wrong.status, 400);
    const { entries: later } = await findText("while signed in");
    assert.equal(later[0]?.action, "sign-in.failed");
  });

  void test("has what goes wrong, and each crash once", async () => {
    const { id } = await admin.room();
    const database = openDatabase(config.databaseUrl);
    const audit: AuditService = new AuditService(database);
    const watch: ProblemWatch = new ProblemWatch(
      database,
      new RunnerClient({
        ...config,
        rooms: { ...config.rooms, runnerUrl },
      }),
      audit,
    );
    problems.push({ source: "Runner", problem: "Couldn't back up x: full" });
    crashes.set(id, new Date().toISOString());
    await watch.look();
    await watch.look();
    // Another one, later.
    await new Promise<void>((done): void => void setTimeout(done, 20));
    crashes.set(id, new Date().toISOString());
    await watch.look();
    crashes.clear();
    await database.destroy();
    const { entries } = await search({ actions: [...AUDIT_PROBLEMS] });
    assert.equal((await findText("out of memory")).total, 2);
    assert.deepEqual(
      entries
        .filter(({ actor }) => actor === "website")
        .map(({ action, target }) => `${action}|${target}`)
        .sort(),
      ["room.crash|Third", "room.crash|Third", "website.error|Runner"],
    );
  });

  void test("errors of the website are written down, but not to visitors", async () => {
    // PostgreSQL doesn't take this number.
    const { id } = await admin.room();
    const response: Response = await player.send(
      "GET",
      `/rooms/${id}/entries/99999999999`,
    );
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes("range"));
    await new Promise<void>((done): void => void setTimeout(done, 200));
    const { entries } = await list("website", "out of range");
    assert.equal(entries[0]?.action, "website.error");
  });

  void test("knows common browsers", () => {
    assert.equal(
      describeBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36 Edg/148.0.0.0",
      ),
      "Edge on Windows",
    );
    assert.equal(
      describeBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
      ),
      "Safari on iOS",
    );
    assert.equal(describeBrowser("curl/8"), "Not a known browser");
  });

  void test("hides passwords in commands", () => {
    assert.equal(
      hidePasswords("/option server_password a b"),
      "/option server_password (hidden)",
    );
    assert.equal(hidePasswords("!admin login x"), "!admin login (hidden)");
    assert.equal(hidePasswords("/hint Bob Sword"), "/hint Bob Sword");
  });

  void test("each room has its own log, which goes with it", async () => {
    const lobby = { name: "Own log", gamesPerPlayer: 5, previous: "keep" };
    await send(admin, "POST", "/rooms/lobby", lobby);
    const { id }: RoomDetails = await player.room();
    await send(player, "POST", `/rooms/${id}/entries`, { yaml: "Zoe" });
    const entry = (await player.room()).lobby?.entries[0]?.id ?? 0;
    await send(player, "DELETE", `/rooms/${id}/entries/${String(entry)}`);

    const path = `/audit/rooms/${id}`;
    const actions = async (query: AuditQuery): Promise<string[]> =>
      (await search(query, path)).entries.map(
        ({ action, target }) => `${action}|${target}`,
      );
    const settings = ["player.remove|Zoe", "player.add|Zoe"];
    assert.deepEqual(await actions({ who: "any" }), [
      ...settings,
      "room.create|Own log",
    ]);
    assert.deepEqual(
      await actions({ actions: [...AUDIT_KINDS.players] }),
      settings,
    );
    assert.equal((await player.send("GET", path)).status, 401);

    // Nothing of it stays, but the log of the website still has the names.
    await send(admin, "DELETE", `/rooms/${id}`);
    assert.deepEqual(await actions({ who: "any" }), []);
    assert.equal((await findText("Own log")).total, 2);
  });

  void test("commands of players are only in the log of the room", async () => {
    await send(admin, "POST", "/rooms?name=Commands&previous=keep");
    const { id }: RoomDetails = await player.room();
    const say = (text: string): number =>
      events.push(JSON.stringify({ type: "command", player: "Al", text }));
    const read = (): Promise<AuditResponse> =>
      search({ who: "al" }, `/audit/rooms/${id}`);
    say("!hint Sword");
    events.push("not JSON", JSON.stringify({ type: "end" }));
    // Without waiting for the next look, as the output is gone after stopping.
    await send(admin, "POST", `/rooms/${id}/state`, { action: "stop" });
    await send(admin, "POST", `/rooms/${id}/state`, { action: "stop" });
    const { entries } = await read();
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.target, "Al");
    assert.equal(entries[0].detail, "!hint Sword");
    assert.equal(entries[0].actor, "player");

    // By itself.
    say("!missing");
    for (let tries = 0; tries < 80 && (await read()).total < 2; tries += 1) {
      await new Promise<void>((done): void => void setTimeout(done, 100));
    }
    assert.equal((await read()).total, 2);
    assert.equal((await list("commands")).total, 0);
    assert.equal((await findText("!hint")).total, 0);

    await send(admin, "DELETE", `/rooms/${id}`);
    const left = await onDatabase(
      "select id from audit where action = 'player.command'",
    );
    assert.deepEqual(left, []);
  });
});
