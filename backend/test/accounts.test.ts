import "reflect-metadata";

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";

import { Client } from "pg";

import { startApp, type RunningApp } from "../src/app.js";
import { SignInLimit } from "../src/auth/sign-in-limit.js";
import type { Config } from "../src/config.js";
import type {
  AccountResponse,
  ManagedUser,
  ResetPasswordResponse,
  UsersResponse,
} from "../src/contract.js";

// Runs against a real PostgreSQL server, in a database of its own.
const SERVER: string =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:test@127.0.0.1:55432/postgres";
const NAME = `test_${String(Date.now())}`;
const SITE = "https://hints.example.com";
const ADMIN = { username: "TheAdmin", password: "admin-password-1" };

const databaseUrl: URL = new URL(SERVER);
databaseUrl.pathname = `/${NAME}`;
const config: Config = {
  port: 0,
  databaseUrl: databaseUrl.href,
  authSecret: "a-secret-that-is-only-for-the-tests!",
  siteOrigin: SITE,
  firstAdmin: ADMIN,
};

async function onServer(command: string): Promise<void> {
  const client: Client = new Client({ connectionString: SERVER });
  await client.connect();
  await client.query(command);
  await client.end();
}

let app: RunningApp;
let address = 0;

/** A browser with its own cookies. Each has its own address, unless one is given. */
class Visitor {
  private cookie = "";
  constructor(
    private readonly ip: string = `10.0.0.${String((address += 1))}`,
  ) {}

  async send(
    method: string,
    path: string,
    body?: unknown,
    origin: string | null = SITE,
  ): Promise<Response> {
    const { port } = app.server.address() as AddressInfo;
    const response: Response = await fetch(
      `http://127.0.0.1:${String(port)}/api${path}`,
      {
        method,
        headers: {
          "x-client-address": this.ip,
          ...(origin !== null && { origin }),
          ...(this.cookie && { cookie: this.cookie }),
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      },
    );
    for (const cookie of response.headers.getSetCookie()) {
      this.cookie = cookie.split(";", 1)[0] ?? "";
    }
    return response;
  }

  async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response: Response = await this.send(method, path, body);
    const text: string = await response.text();
    assert.equal(response.status, 200, `${method} ${path}: ${text}`);
    return JSON.parse(text) as T;
  }

  signUp(username: string, password = "user-password-1"): Promise<Response> {
    return this.send("POST", "/auth/sign-up/email", { username, password });
  }

  signIn(username: string, password = "user-password-1"): Promise<Response> {
    return this.send("POST", "/auth/sign-in/username", { username, password });
  }

  async account(): Promise<AccountResponse["account"]> {
    return (await this.json<AccountResponse>("GET", "/account")).account;
  }
}

const admin: Visitor = new Visitor();

async function find(username: string): Promise<ManagedUser> {
  const { users }: UsersResponse = await admin.json<UsersResponse>(
    "GET",
    `/users?search=${encodeURIComponent(username)}`,
  );
  const user: ManagedUser | undefined = users.find(
    (one: ManagedUser): boolean => one.username === username,
  );
  assert.ok(user, `${username} is not listed`);
  return user;
}

async function newUser(username: string): Promise<[Visitor, ManagedUser]> {
  const visitor: Visitor = new Visitor();
  assert.equal((await visitor.signUp(username)).status, 200);
  return [visitor, await find(username)];
}

await describe("accounts", () => {
  before(async (): Promise<void> => {
    await onServer(`create database ${NAME}`);
    app = await startApp(config);
    assert.equal(
      (await admin.signIn(ADMIN.username, ADMIN.password)).status,
      200,
    );
  });

  after(async (): Promise<void> => {
    await app.close();
    await onServer(`drop database ${NAME} with (force)`);
  });

  void test("the first admin comes from the settings, once", async () => {
    assert.equal((await admin.account())?.role, "admin");
    const second: RunningApp = await startApp({
      ...config,
      firstAdmin: { username: "Another", password: "another-password" },
    });
    await second.close();
    const { total }: UsersResponse = await admin.json("GET", "/users");
    assert.equal(total, 1);
  });

  void test("signing up makes a normal user, and nothing else can be set", async () => {
    const visitor: Visitor = new Visitor();
    assert.equal(await visitor.account(), null);
    const body = { username: "Sneaky.One", password: "user-password-1" };
    for (const extra of [
      { role: "admin" },
      { email: "someone@example.com" },
      { banned: false },
      { image: "https://evil.example/x.png" },
    ]) {
      const refused: Response = await visitor.send(
        "POST",
        "/auth/sign-up/email",
        { ...body, ...extra },
      );
      assert.equal(refused.status, 400, JSON.stringify(extra));
    }
    const response: Response = await new Visitor("10.9.9.9").signUp(
      body.username,
    );
    assert.equal(response.status, 200);
    const cookie: string = response.headers.getSetCookie()[0] ?? "";
    assert.match(cookie, /^__Secure-/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /SameSite=Lax/);
    await visitor.signIn(body.username);
    const account = await visitor.account();
    assert.equal(account?.username, "Sneaky.One");
    assert.equal(account.role, "user");
  });

  void test("usernames are unique without regard to case, and checked", async () => {
    await newUser("Taken");
    const again: Response = await new Visitor().signUp("tAKEN");
    assert.ok(again.status >= 400);
    assert.match(await again.text(), /already/i);
    for (const name of ["ab", "has space", "x".repeat(31), "<b>bold</b>", ""]) {
      assert.ok((await new Visitor().signUp(name)).status >= 400, name);
    }
    assert.ok((await new Visitor().signUp("ShortPass", "short")).status >= 400);
  });

  void test("signing in ignores case and signing out ends the session", async () => {
    await newUser("Casey");
    const visitor: Visitor = new Visitor();
    assert.equal((await visitor.signIn("cASEY")).status, 200);
    assert.equal((await visitor.account())?.username, "Casey");
    assert.equal(
      (await visitor.send("POST", "/auth/sign-out", {})).status,
      200,
    );
    assert.equal(await visitor.account(), null);
  });

  void test("a wrong password and an unknown name get the same answer", async () => {
    await newUser("Known");
    const wrong: Response = await new Visitor().signIn(
      "Known",
      "wrong-password",
    );
    const unknown: Response = await new Visitor().signIn(
      "Nobody",
      "wrong-password",
    );
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(await wrong.text(), await unknown.text());
  });

  void test("only admins manage users", async () => {
    const [moderator, { id }] = await newUser("Moddy");
    const [user, target] = await newUser("Plain");
    assert.equal(
      (await admin.send("PATCH", `/users/${id}`, { role: "moderator" })).status,
      204,
    );
    // The new role counts straight away, without signing in again.
    assert.equal((await moderator.account())?.role, "moderator");

    const attempts: [string, string, unknown?][] = [
      ["GET", "/users"],
      ["PATCH", `/users/${target.id}`, { role: "admin" }],
      ["POST", `/users/${target.id}/reset-password`],
      ["DELETE", `/users/${target.id}`],
    ];
    for (const [method, path, body] of attempts) {
      const nobody: Response = await new Visitor().send(method, path, body);
      assert.equal(nobody.status, 401, `${method} ${path} signed out`);
      for (const visitor of [moderator, user]) {
        const response: Response = await visitor.send(method, path, body);
        assert.equal(response.status, 403, `${method} ${path}`);
      }
    }
    assert.equal((await find("Plain")).role, "user");
  });

  void test("the auth library's own admin routes are closed", async () => {
    for (const path of [
      "/admin/set-role",
      "/admin/list-users",
      "/admin/impersonate-user",
      "/update-user",
      "/sign-in/email",
      "/delete-user",
      "/sign-up/email/",
      "/../auth/admin/set-role",
    ]) {
      const response: Response = await admin.send("POST", `/auth${path}`, {});
      assert.ok(
        [400, 404].includes(response.status),
        `${path} ${String(response.status)}`,
      );
    }
    assert.equal(
      (await admin.send("GET", "/auth/admin/list-users")).status,
      404,
    );
    assert.equal((await admin.send("GET", "/auth/get-session")).status, 404);
  });

  void test("a blocked user is signed out and can't come back until unblocked", async () => {
    const [visitor, { id }] = await newUser("Blocky");
    await admin.send("PATCH", `/users/${id}`, { blocked: true });
    assert.equal(await visitor.account(), null);
    assert.equal((await find("Blocky")).blocked, true);
    const response: Response = await visitor.signIn("Blocky");
    assert.equal(response.status, 403);
    assert.match(await response.text(), /blocked/);
    await admin.send("PATCH", `/users/${id}`, { blocked: false });
    assert.equal((await visitor.signIn("Blocky")).status, 200);
  });

  void test("a reset password replaces the old one and signs out", async () => {
    const [visitor, { id }] = await newUser("Forgetful");
    const { password }: ResetPasswordResponse = (await (
      await admin.send("POST", `/users/${id}/reset-password`)
    ).json()) as ResetPasswordResponse;
    assert.equal(await visitor.account(), null);
    assert.equal((await visitor.signIn("Forgetful")).status, 401);
    assert.equal((await visitor.signIn("Forgetful", password)).status, 200);

    const changed: Response = await visitor.send(
      "POST",
      "/auth/change-password",
      {
        currentPassword: password,
        newPassword: "my-own-password",
        revokeOtherSessions: true,
      },
    );
    assert.equal(changed.status, 200);
    assert.equal((await visitor.account())?.username, "Forgetful");
    assert.equal(
      (await new Visitor().signIn("Forgetful", "my-own-password")).status,
      200,
    );
  });

  void test("a deleted user is gone, and the name is free again", async () => {
    const [visitor, { id }] = await newUser("Leaver");
    assert.equal((await admin.send("DELETE", `/users/${id}`)).status, 204);
    assert.equal(await visitor.account(), null);
    assert.equal((await visitor.signIn("Leaver")).status, 401);
    assert.equal((await admin.send("DELETE", `/users/${id}`)).status, 404);
    await newUser("Leaver");
  });

  void test("admins can't lock themselves out, and wrong changes are refused", async () => {
    const { id }: ManagedUser = await find(ADMIN.username);
    assert.equal(
      (await admin.send("PATCH", `/users/${id}`, { role: "user" })).status,
      403,
    );
    assert.equal(
      (await admin.send("PATCH", `/users/${id}`, { blocked: true })).status,
      403,
    );
    assert.equal((await admin.send("DELETE", `/users/${id}`)).status, 403);
    const [, target] = await newUser("Target");
    for (const body of [
      {},
      { role: "owner" },
      { blocked: "yes" },
      { username: "x" },
    ]) {
      const response: Response = await admin.send(
        "PATCH",
        `/users/${target.id}`,
        body,
      );
      assert.equal(response.status, 400, JSON.stringify(body));
    }
    assert.equal(
      (await admin.send("PATCH", "/users/nope", { blocked: true })).status,
      404,
    );
  });

  void test("the search takes text literally", async () => {
    await newUser("under_score");
    await newUser("underXscore");
    const { users }: UsersResponse = await admin.json(
      "GET",
      "/users?search=R_S",
    );
    assert.deepEqual(
      users.map(({ username }): string => username),
      ["under_score"],
    );
    assert.equal(
      (await admin.json<UsersResponse>("GET", "/users?search=%25")).total,
      0,
    );
    assert.equal((await admin.send("GET", "/users?page=0")).status, 400);
  });

  void test("requests from other sites are refused", async () => {
    const [visitor, { id }] = await newUser("Origin");
    for (const origin of ["https://evil.example", "null", null]) {
      const user: Response = await visitor.send(
        "POST",
        "/auth/sign-out",
        {},
        origin,
      );
      assert.equal(user.status, 403);
      const change: Response = await admin.send(
        "DELETE",
        `/users/${id}`,
        undefined,
        origin,
      );
      assert.equal(change.status, 403);
    }
    assert.equal((await visitor.account())?.username, "Origin");
  });

  void test("too many attempts from one address are stopped", async () => {
    const visitor: Visitor = new Visitor();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      statuses.push((await visitor.signIn("Nobody", "wrong-password")).status);
    }
    assert.equal(statuses[9], 401);
    assert.equal(statuses[10], 429);
  });

  void test("too many wrong passwords for one account are stopped from any address", async () => {
    const [signedIn] = await newUser("Victim");
    for (let attempt = 0; attempt < 20; attempt += 1) {
      assert.equal(
        (await new Visitor().signIn("victim", "wrong-password")).status,
        401,
      );
    }
    assert.equal((await new Visitor().signIn("Victim")).status, 429);
    assert.equal((await signedIn.account())?.username, "Victim");
  });

  void test("the limit per account ends after a while or a right password", () => {
    const limit: SignInLimit = new SignInLimit();
    for (let attempt = 0; attempt < 20; attempt += 1) limit.fail("a", 0);
    assert.equal(limit.isBlocked("a", 1000), true);
    assert.equal(limit.isBlocked("b", 1000), false);
    assert.equal(limit.isBlocked("a", 16 * 60 * 1000), false);
    limit.succeed("a");
    assert.equal(limit.isBlocked("a", 1000), false);
  });
});
