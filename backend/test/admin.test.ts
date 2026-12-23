import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startApp, type RunningApp } from "../src/app.js";
import type { AccountResponse } from "../src/contract.js";
import { AddressLimit } from "../src/shared/address-limit.js";
import {
  PASSWORD,
  Visitor,
  admin,
  config,
  onDatabase,
  startSite,
  stopSite,
} from "./site.js";

await describe("the admin", () => {
  before((): Promise<void> => startSite());
  after(stopSite);

  void test("comes from the settings, once", async () => {
    const answer: AccountResponse = await admin.json("GET", "/account");
    assert.deepEqual(answer, {
      isAdmin: true,
      room: config.rooms.address,
      hasPasskeys: true,
      waitingGames: 0,
    });
    const second: RunningApp = await startApp({
      ...config,
      adminPassword: "another-password",
    });
    await second.close();
    assert.equal((await onDatabase('select 1 from "user"')).length, 1);
    assert.equal((await new Visitor().signIn("another-password")).status, 401);
  });

  void test("signs in with only a password, and out again", async () => {
    const visitor: Visitor = new Visitor();
    assert.equal(await visitor.isAdmin(), false);
    const wrong: Response = await visitor.signIn("wrong-password");
    assert.equal(wrong.status, 401);
    assert.match(await wrong.text(), /This password is wrong/);
    const named: Response = await visitor.send(
      "POST",
      "/auth/sign-in/username",
      { username: "admin", password: PASSWORD },
    );
    assert.equal(named.status, 400);

    const response: Response = await visitor.signIn();
    assert.equal(response.status, 200);
    const cookie: string = response.headers.getSetCookie()[0] ?? "";
    assert.match(cookie, /^__Secure-/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /SameSite=Lax/);
    assert.equal(await visitor.isAdmin(), true);
    assert.equal(
      (await visitor.send("POST", "/auth/sign-out", {})).status,
      200,
    );
    assert.equal(await visitor.isAdmin(), false);
  });

  void test("nobody can make an account, or reach the rest of the library", async () => {
    for (const path of [
      "/sign-up/email",
      "/sign-up/email/",
      "/sign-in/email",
      "/sign-in/social",
      "/update-user",
      "/delete-user",
      "/admin/set-role",
      "/../auth/sign-up/email",
    ]) {
      const response: Response = await admin.send("POST", `/auth${path}`, {
        email: "a@example.com",
        name: "a",
        username: "abc",
        password: "user-password-1",
      });
      assert.ok(
        [400, 404].includes(response.status),
        `${path} ${String(response.status)}`,
      );
    }
    assert.equal((await admin.send("GET", "/auth/get-session")).status, 404);
    assert.equal((await onDatabase('select 1 from "user"')).length, 1);
  });

  void test("a new password replaces the old one and signs out elsewhere", async () => {
    const other: Visitor = new Visitor();
    await other.signIn();
    const change = async (from: string, to: string): Promise<number> =>
      (
        await admin.send("POST", "/auth/change-password", {
          currentPassword: from,
          newPassword: to,
          revokeOtherSessions: true,
        })
      ).status;
    assert.equal(await change(PASSWORD, "short"), 400);
    assert.equal(await change(PASSWORD, "my-own-password"), 200);
    assert.equal(await admin.isAdmin(), true);
    assert.equal(await other.isAdmin(), false);
    assert.equal((await new Visitor().signIn()).status, 401);
    assert.equal(await change("my-own-password", PASSWORD), 200);
  });

  void test("requests from other sites are refused", async () => {
    for (const origin of ["https://evil.example", "null", null]) {
      for (const [method, path] of [
        ["POST", "/auth/sign-out"],
        ["POST", "/rooms/lobby"],
        ["DELETE", "/rooms/x"],
      ] as const) {
        const { status } = await admin.send(method, path, {}, origin);
        assert.equal(status, 403, `${path} from ${String(origin)}`);
      }
    }
    assert.equal(await admin.isAdmin(), true);
  });

  void test("too many attempts from one address are stopped", async () => {
    const visitor: Visitor = new Visitor();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      statuses.push((await visitor.signIn("wrong-password")).status);
    }
    assert.equal(statuses[9], 401);
    assert.equal(statuses[10], 429);
    // That must not keep the admin out.
    assert.equal((await new Visitor().signIn()).status, 200);
  });

  void test("the limit ends after a while, or when it is forgotten", () => {
    const limit: AddressLimit = new AddressLimit(20, 1000);
    for (let attempt = 0; attempt < 20; attempt += 1) limit.count("a", 0);
    assert.equal(limit.isReached("a", 500), true);
    assert.equal(limit.isReached("b", 500), false);
    assert.equal(limit.isReached("a", 1500), false);
    limit.forget("a");
    assert.equal(limit.isReached("a", 500), false);
  });
});
