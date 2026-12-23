import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { hidePasswords } from "../src/audit/hide-passwords.js";
import type { AuditEntry, AuditResponse } from "../src/contract.js";
import { AuditService } from "../src/audit/audit.service.js";
import { ProblemWatch } from "../src/audit/problem-watch.service.js";
import { openDatabase } from "../src/database/database.js";
import { RunnerClient } from "../src/rooms/runner-client.js";
import { describeBrowser } from "../src/shared/describe-browser.js";
import { crashes, problems, startRunner, stopRunner } from "./fake-runner.js";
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

  const list = (query = ""): Promise<AuditResponse> =>
    admin.json("GET", `/audit?${query}`);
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

  void test("can be searched and filtered", async () => {
    const { entries, total } = await list("kind=games&search=LOGGED");
    assert.equal(total, 5);
    assert.ok(entries.every(({ action }) => action.startsWith("apworld.")));
    assert.equal((await list("search=%25")).total, 0);
    assert.equal((await admin.send("GET", "/audit?kind=x")).status, 400);
  });

  void test("forgets what is older than half a year", async () => {
    await onDatabase(
      `update audit set "createdAt" = now() - interval '181 days' where target = 'zelda.rom'`,
    );
    await send(admin, "DELETE", "/roms/other.rom");
    assert.equal((await list("search=zelda.rom")).total, 0);
    assert.ok((await list()).total > 0);
  });

  void test("has who signs in, and counts who fails to", async () => {
    const stranger: Visitor = new Visitor("198.51.100.7");
    for (let tries = 0; tries < 3; tries += 1) {
      await stranger.signIn("wrong-password");
    }
    await stranger.signIn();
    const { entries } = await list("kind=security&search=198.51.100.7");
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
    const { entries: later } = await list("search=while signed in");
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
    const { entries } = await list("kind=problems");
    assert.equal((await list("search=out of memory")).total, 2);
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
    const { entries } = await list("kind=website&search=out of range");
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
});
