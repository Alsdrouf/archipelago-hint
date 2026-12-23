import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { hidePasswords } from "../src/audit/hide-passwords.js";
import type { AuditEntry, AuditResponse } from "../src/contract.js";
import { startRunner, stopRunner } from "./fake-runner.js";
import {
  admin,
  ADMIN,
  find,
  moderator,
  newUser,
  onDatabase,
  startSite,
  stopSite,
  type Visitor,
} from "./site.js";

await describe("log of the admins", () => {
  let host: Visitor;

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
    host = await moderator("Host");
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("only admins see it", async () => {
    assert.equal((await host.send("GET", "/audit")).status, 403);
  });

  void test("has what admins do to accounts", async () => {
    const [guest, { id }] = await newUser("Guest");
    await send(guest, "PUT", "/account/username", { username: "Visitor" });
    await send(admin, "PATCH", `/users/${id}`, {
      role: "moderator",
      blocked: true,
    });
    // Nothing changes, so there is nothing to see.
    await send(admin, "PATCH", `/users/${id}`, { blocked: true });
    const answer: Response = await admin.send(
      "POST",
      `/users/${id}/reset-password`,
    );
    const { password } = (await answer.json()) as { password: string };
    await send(admin, "DELETE", `/users/${id}`);
    const entries: string[] = await latest(7);
    assert.ok(!entries.join().includes(password));
    assert.equal(entries.at(-1), `${ADMIN.username}|account.delete|Visitor|-`);
    for (const expected of [
      "Guest|account.create|Guest|-",
      "Visitor|account.rename|Visitor|Was Guest",
      `${ADMIN.username}|account.role|Visitor|user → moderator`,
      `${ADMIN.username}|account.block|Visitor|-`,
      `${ADMIN.username}|account.reset-password|Visitor|-`,
    ]) {
      assert.ok(entries.includes(expected), expected);
    }
    assert.equal(
      (await list("search=Visitor")).entries.filter(
        ({ action }): boolean => action === "account.block",
      ).length,
      1,
    );
  });

  void test("has what happens to rooms, without passwords", async () => {
    const response: Response = await host.send("POST", "/rooms?name=First");
    const { id } = (await response.json()) as { id: string };
    await send(host, "PATCH", `/rooms/${id}`, {
      name: "Second",
      isPublic: true,
      settings: {
        password: "hunter2",
        hintCost: 10,
        releaseMode: "auto",
        collectMode: "auto",
        remainingMode: "goal",
      },
    });
    await send(host, "POST", `/rooms/${id}/state`, { action: "stop" });
    const { id: hostId } = await find("Host");
    await send(admin, "POST", `/rooms/${id}/moderators`, { username: "host" });
    await send(admin, "DELETE", `/rooms/${id}/moderators/${hostId}`);
    await send(admin, "DELETE", `/rooms/${id}`);
    assert.deepEqual(await latest(6), [
      "Host|room.import|First|-",
      "Host|room.change|Second|Was First, Now public, Server settings",
      "Host|room.stop|Second|-",
      `${ADMIN.username}|room.add-moderator|Second|Host`,
      `${ADMIN.username}|room.remove-moderator|Second|Host`,
      `${ADMIN.username}|room.delete|Second|-`,
    ]);
  });

  void test("has the added games, and nothing that was refused", async () => {
    await send(host, "POST", "/apworlds", "logged");
    const [{ id } = { id: "" }] = await admin.json<{ id: string }[]>(
      "GET",
      "/apworlds",
    );
    assert.equal(
      (
        await host.send("POST", `/apworlds/${id}/decision`, {
          isApproved: true,
        })
      ).status,
      403,
    );
    await send(admin, "POST", `/apworlds/${id}/decision`, {
      isApproved: false,
      note: "No",
    });
    await send(admin, "DELETE", "/roms/zelda.rom");
    assert.deepEqual(await latest(3), [
      "Host|apworld.add|logged.apworld|Version 1.0.0",
      `${ADMIN.username}|apworld.reject|logged.apworld|No`,
      `${ADMIN.username}|rom.remove|zelda.rom|-`,
    ]);
  });

  void test("can be searched and filtered", async () => {
    const { entries, total } = await list("kind=games&search=LOGGED");
    assert.equal(total, 2);
    assert.ok(entries.every(({ action }) => action.startsWith("apworld.")));
    assert.equal((await list("search=%25")).total, 0);
    assert.equal((await admin.send("GET", "/audit?kind=x")).status, 400);
  });

  void test("forgets what is older than half a year", async () => {
    await onDatabase(
      `update audit set "createdAt" = now() - interval '181 days' where target = 'zelda.rom'`,
    );
    await newUser("Later");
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
