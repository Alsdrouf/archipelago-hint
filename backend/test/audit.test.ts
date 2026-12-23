import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { hidePasswords } from "../src/audit/hide-passwords.js";
import type { AuditEntry, AuditResponse } from "../src/contract.js";
import { startRunner, stopRunner } from "./fake-runner.js";
import { Visitor, admin, onDatabase, startSite, stopSite } from "./site.js";

await describe("log of the admin", () => {
  const player: Visitor = new Visitor();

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
    await startSite({ runnerUrl: await startRunner() });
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

  void test("hides passwords in commands", () => {
    assert.equal(
      hidePasswords("/option server_password a b"),
      "/option server_password (hidden)",
    );
    assert.equal(hidePasswords("!admin login x"), "!admin login (hidden)");
    assert.equal(hidePasswords("/hint Bob Sword"), "/hint Bob Sword");
  });
});
