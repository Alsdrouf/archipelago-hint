import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { readConfig } from "../src/config.js";
import type {
  AccountResponse,
  BackupCodesResponse,
  ProviderResponse,
  ResetPasswordResponse,
  SignInMethods,
  SignInResponse,
  TwoFactorSetup,
} from "../src/contract.js";
import { FakePasskey } from "./fake-passkey.js";
import { fakeProviders, realProviders } from "./fake-providers.js";
import {
  SITE,
  Visitor,
  admin,
  find,
  newUser,
  onDatabase,
  startSite,
  stopSite,
} from "./site.js";

const PASSWORD = "user-password-1";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** What an authenticator app shows. */
function codeOf(uri: string, stepsLater = 0): string {
  const secret: string = new URL(uri).searchParams.get("secret") ?? "";
  const bits: string = Array.from(secret)
    .map((one): string => ALPHABET.indexOf(one).toString(2).padStart(5, "0"))
    .join("");
  const key: Buffer = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte): number => parseInt(byte, 2)),
  );
  const step: Buffer = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsLater));
  const hash: Buffer = createHmac("sha1", key).update(step).digest();
  const at: number = (hash.at(-1) ?? 0) & 15;
  const code: number = (hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

async function status(
  visitor: Visitor,
  method: string,
  path: string,
  body?: unknown,
): Promise<number> {
  return (await visitor.send(method, path, body)).status;
}

const methods = (visitor: Visitor): Promise<SignInMethods> =>
  visitor.json("GET", "/account/sign-in-methods");

/** Goes to the provider and back. Returns the page that it ends on. */
async function goThrough(
  visitor: Visitor,
  provider: string,
  who: string,
  start: [string, object] = ["/auth/sign-in/social", { page: "/rooms/abc" }],
): Promise<string> {
  const { url }: ProviderResponse = await visitor.json("POST", start[0], {
    provider,
    ...start[1],
  });
  const state: string = new URL(url).searchParams.get("state") ?? "";
  const response: Response = await visitor.send(
    "GET",
    `/auth/callback/${provider}?code=${who}&state=${encodeURIComponent(state)}`,
  );
  assert.equal(response.status, 302);
  return response.headers.get("location") ?? "";
}

const link = (
  visitor: Visitor,
  provider: string,
  who: string,
): Promise<string> =>
  goThrough(visitor, provider, who, ["/auth/link-social", {}]);

async function turnOn(visitor: Visitor): Promise<TwoFactorSetup> {
  const setup: TwoFactorSetup = await visitor.json(
    "POST",
    "/auth/two-factor/enable",
    { password: PASSWORD },
  );
  assert.equal((await methods(visitor)).hasTwoFactor, false);
  assert.equal(
    await status(visitor, "POST", "/auth/two-factor/verify-totp", {
      code: codeOf(setup.totpURI),
    }),
    200,
  );
  return setup;
}

async function addPasskey(
  visitor: Visitor,
  passkey: FakePasskey,
): Promise<Response> {
  const options: { challenge: string } = await visitor.json(
    "GET",
    "/auth/passkey/generate-register-options",
  );
  return visitor.send("POST", "/auth/passkey/verify-registration", {
    response: passkey.register(options),
    name: "My phone",
  });
}

async function usePasskey(
  visitor: Visitor,
  passkey: FakePasskey,
): Promise<Response> {
  const options: { challenge: string } = await visitor.json(
    "GET",
    "/auth/passkey/generate-authenticate-options",
  );
  return visitor.send("POST", "/auth/passkey/verify-authentication", {
    response: passkey.signIn(options),
  });
}

/** As if everyone signed in two days ago. */
const letTimePass = (): Promise<unknown> =>
  onDatabase(`update session set "createdAt" = now() - interval '2 days'`);

await describe("sign-in methods", () => {
  before(async (): Promise<void> => {
    fakeProviders();
    await startSite();
  });
  after(async (): Promise<void> => {
    await stopSite();
    realProviders();
  });

  void test("the settings decide what is offered", async () => {
    const { signIn }: AccountResponse = await new Visitor().json(
      "GET",
      "/account",
    );
    assert.deepEqual(signIn, {
      providers: ["google", "discord"],
      hasPasskeys: true,
    });
    const env = {
      DATABASE_URL: "x",
      AUTH_SECRET: "x".repeat(32),
      INTERNAL_SECRET: "x".repeat(32),
      RUNNER_URL: "http://runner",
      GATEWAY_HOST: "x",
      ROOM_PORTS: "1-2",
      GOOGLE_CLIENT_ID: "",
    };
    for (const [site, isPossible] of [
      ["http://localhost:3000", true],
      ["https://hints.example.com", true],
      ["http://hints.example.com", false],
      ["https://192.168.1.4", false],
      ["https://[::1]", false],
    ] as const) {
      const config = readConfig({ ...env, SITE_URL: site });
      assert.equal(config.signIn.hasPasskeys, isPossible, site);
      assert.equal(config.signIn.google, null);
    }
    assert.throws(() => readConfig({ ...env, DISCORD_CLIENT_ID: "only" }));
  });

  void test("someone new comes in with Google, and nothing about them is kept", async () => {
    const visitor: Visitor = new Visitor();
    assert.equal(
      await goThrough(visitor, "google", "sub-1"),
      "/account?new=1&next=%2Frooms%2Fabc",
    );
    const name: string = (await visitor.account())?.username ?? "";
    assert.match(name, /^player-\d{5}$/);
    const kept: string = JSON.stringify([
      await onDatabase(`select * from "user" where "username" = $1`, [name]),
      await onDatabase(`select * from "account"`),
    ]);
    assert.doesNotMatch(kept, /gmail|Real Name|secret-token|signature/);

    const again: Visitor = new Visitor();
    assert.equal(await goThrough(again, "google", "sub-1"), "/rooms/abc");
    assert.equal((await again.account())?.username, name);
  });

  void test("a blocked account can't come in with Google either", async () => {
    const visitor: Visitor = new Visitor();
    await goThrough(visitor, "google", "sub-blocked");
    const { id } = (await visitor.account()) ?? { id: "" };
    await admin.send("PATCH", `/users/${id}`, { blocked: true });
    const again: Visitor = new Visitor();
    assert.match(
      await goThrough(again, "google", "sub-blocked"),
      /^\/account\?error=BANNED_USER/,
    );
    assert.equal(await again.account(), null);
  });

  void test("Discord gives a name, changed when someone has it", async () => {
    const names: string[] = [];
    for (const who of ["1001", "1002", "1003"]) {
      const visitor: Visitor = new Visitor();
      await goThrough(visitor, "discord", who);
      names.push((await visitor.account())?.username ?? "");
    }
    assert.equal(names[0], "disco.dan");
    assert.match(names[1] ?? "", /^disco\.dan-\d{5}$/);
    assert.match(names[2] ?? "", /^player-\d{5}$/);
  });

  void test("a failed or made-up answer signs nobody in", async () => {
    const visitor: Visitor = new Visitor();
    assert.match(
      await goThrough(visitor, "google", "wrong"),
      /^\/account\?error=/,
    );
    const { url }: ProviderResponse = await visitor.json(
      "POST",
      "/auth/sign-in/social",
      { provider: "google", page: "/" },
    );
    const state: string = new URL(url).searchParams.get("state") ?? "";
    // Someone else's browser, such as with a link from an attacker.
    const other: Visitor = new Visitor();
    for (const path of [`code=sub-1&state=${state}`, "code=sub-1", "state=x"]) {
      const answer: Response = await other.send(
        "GET",
        `/auth/callback/google?${path}`,
      );
      assert.match(
        answer.headers.get("location") ?? "",
        /^(https:\/\/hints\.example\.com)?\/account\?error=/,
      );
    }
    assert.equal(await other.account(), null);
    assert.equal(await status(other, "GET", "/auth/callback/github"), 404);
  });

  void test("nobody can be sent to another website", async () => {
    for (const page of [
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
    ]) {
      const visitor: Visitor = new Visitor();
      const location: string = await goThrough(visitor, "google", "sub-1", [
        "/auth/sign-in/social",
        { page },
      ]);
      assert.equal(location, "/", page);
    }
    for (const extra of [
      { callbackURL: "https://evil.example" },
      { scopes: ["email"] },
      { idToken: { token: "x" } },
    ]) {
      assert.ok(
        [400, 403].includes(
          await status(new Visitor(), "POST", "/auth/sign-in/social", {
            provider: "google",
            page: "/",
            ...extra,
          }),
        ),
      );
    }
  });

  void test("accounts are only joined by their owner", async () => {
    const [alice] = await newUser("LinkAlice");
    const [bob] = await newUser("LinkBob");
    assert.equal(await link(alice, "discord", "2001"), "/account");
    assert.deepEqual((await methods(alice)).providers, ["discord"]);
    const other: Visitor = new Visitor();
    await goThrough(other, "discord", "2001");
    assert.equal((await other.account())?.username, "LinkAlice");

    assert.match(await link(bob, "discord", "2001"), /error=/);
    assert.deepEqual((await methods(bob)).providers, []);
    assert.equal(
      await status(new Visitor(), "POST", "/auth/link-social", {
        provider: "google",
      }),
      401,
    );
    assert.equal(
      await status(alice, "DELETE", "/account/providers/discord"),
      204,
    );
    assert.equal(
      await status(alice, "DELETE", "/account/providers/discord"),
      404,
    );
  });

  void test("the last way in can't be removed", async () => {
    const visitor: Visitor = new Visitor();
    await goThrough(visitor, "google", "sub-last");
    const path = "/account/providers/google";
    assert.equal(await status(visitor, "DELETE", path), 409);
    assert.deepEqual((await methods(visitor)).providers, ["google"]);
    assert.equal(
      await status(visitor, "PUT", "/account/password", { password: "short" }),
      400,
    );
    const both: number[] = await Promise.all(
      [1, 2].map((): Promise<number> =>
        status(visitor, "PUT", "/account/password", { password: PASSWORD }),
      ),
    );
    assert.deepEqual(both.sort(), [204, 409]);
    assert.equal(await status(visitor, "DELETE", path), 204);
    const name: string = (await visitor.account())?.username ?? "";
    assert.equal((await new Visitor().signIn(name)).status, 200);
  });

  void test("a new username frees the old one", async () => {
    const [visitor, { id }] = await newUser("OldName");
    await newUser("InUse");
    const rename = (username: string): Promise<number> =>
      status(visitor, "PUT", "/account/username", { username });
    assert.equal(await rename("inuse"), 409);
    assert.equal(await rename("has space"), 400);
    assert.equal(await rename("NewName"), 204);
    assert.equal((await visitor.account())?.username, "NewName");
    assert.equal((await find("NewName")).id, id);
    assert.equal((await new Visitor().signIn("newname")).status, 200);
    await newUser("OldName");
  });

  void test("a code is asked for after the password", async () => {
    const [visitor] = await newUser("Coded");
    assert.equal(
      await status(visitor, "POST", "/auth/two-factor/enable", {
        password: "wrong-password",
      }),
      400,
    );
    const { totpURI }: TwoFactorSetup = await turnOn(visitor);
    assert.equal((await find("Coded")).hasTwoFactor, true);
    assert.equal((await visitor.account())?.username, "Coded");

    const other: Visitor = new Visitor();
    const answer: SignInResponse = await other.json(
      "POST",
      "/auth/sign-in/username",
      { username: "Coded", password: PASSWORD },
    );
    assert.equal(answer.twoFactorRedirect, true);
    assert.equal(await other.account(), null);
    assert.equal(await status(other, "GET", "/rooms"), 401);
    const verify = (code: string, trustDevice = false): Promise<Response> =>
      other.send("POST", "/auth/two-factor/verify-totp", { code, trustDevice });
    const wrong: Response = await verify("000000");
    assert.equal(wrong.status, 401);
    assert.match(await wrong.text(), /This code is wrong/);
    assert.equal((await verify(codeOf(totpURI), true)).status, 200);
    assert.equal((await other.account())?.username, "Coded");

    // This browser isn't asked again, others are.
    await other.send("POST", "/auth/sign-out", {});
    await other.signIn("Coded");
    assert.equal((await other.account())?.username, "Coded");
    const third: Visitor = new Visitor();
    await third.signIn("Coded");
    assert.equal(await third.account(), null);
  });

  void test("codes can't be guessed", async () => {
    const [visitor] = await newUser("Guessed");
    const { totpURI }: TwoFactorSetup = await turnOn(visitor);
    const answers: number[] = [];
    // From many addresses, always with the right password.
    for (let round = 0; round < 3; round += 1) {
      const attacker: Visitor = new Visitor();
      await attacker.signIn("Guessed");
      for (let index = 0; index < 6; index += 1) {
        answers.push(
          await status(attacker, "POST", "/auth/two-factor/verify-totp", {
            code: "000000",
          }),
        );
      }
    }
    assert.ok(answers.filter((one) => one === 401).length <= 13);
    const attacker: Visitor = new Visitor();
    await attacker.signIn("Guessed");
    assert.equal(
      await status(attacker, "POST", "/auth/two-factor/verify-totp", {
        code: codeOf(totpURI),
      }),
      429,
    );
    // The browser that is signed in stays so.
    assert.equal((await visitor.account())?.username, "Guessed");
  });

  void test("backup codes work once", async () => {
    const [visitor] = await newUser("Backup");
    const { backupCodes }: TwoFactorSetup = await turnOn(visitor);
    const use = async (code: string): Promise<number> => {
      const other: Visitor = new Visitor();
      await other.signIn("Backup");
      return status(other, "POST", "/auth/two-factor/verify-backup-code", {
        code,
      });
    };
    const [first = "", second = ""]: string[] = backupCodes;
    assert.ok(backupCodes.length >= 8);
    assert.equal(await use(first), 200);
    assert.equal(await use(first), 401);
    const made: BackupCodesResponse = await visitor.json(
      "POST",
      "/auth/two-factor/generate-backup-codes",
      { password: PASSWORD },
    );
    assert.equal(await use(second), 401);
    assert.equal(await use(made.backupCodes[0] ?? ""), 200);
    assert.equal(
      await status(visitor, "POST", "/auth/two-factor/disable", {
        password: "wrong-password",
      }),
      400,
    );
    assert.equal(
      await status(visitor, "POST", "/auth/two-factor/disable", {
        password: PASSWORD,
      }),
      200,
    );
    const other: Visitor = new Visitor();
    await other.signIn("Backup");
    assert.equal((await other.account())?.username, "Backup");
  });

  void test("an admin can help someone who lost their phone", async () => {
    const [visitor, { id }] = await newUser("LostPhone");
    await turnOn(visitor);
    const path = `/users/${id}/two-factor`;
    assert.equal(await status(visitor, "DELETE", path), 403);
    assert.equal(await status(admin, "DELETE", path), 204);
    const other: Visitor = new Visitor();
    await other.signIn("LostPhone");
    assert.equal((await other.account())?.username, "LostPhone");
    // It can be set up again.
    await turnOn(other);

    const social: Visitor = new Visitor();
    await goThrough(social, "discord", "3001");
    const name: string = (await social.account())?.username ?? "";
    const { password }: ResetPasswordResponse = (await (
      await admin.send("POST", `/users/${(await find(name)).id}/reset-password`)
    ).json()) as ResetPasswordResponse;
    assert.equal((await new Visitor().signIn(name, password)).status, 200);
  });

  void test("a passkey signs in without a password or code", async () => {
    const [visitor, { id }] = await newUser("KeyUser");
    await turnOn(visitor);
    const passkey: FakePasskey = new FakePasskey(SITE);
    assert.equal((await addPasskey(visitor, passkey)).status, 200);
    const [added] = (await methods(visitor)).passkeys;
    assert.equal(added?.name, "My phone");

    const other: Visitor = new Visitor();
    assert.equal((await usePasskey(other, passkey)).status, 200);
    assert.equal((await other.account())?.username, "KeyUser");

    passkey.isVerified = false;
    assert.ok((await usePasskey(new Visitor(), passkey)).status >= 400);
    passkey.isVerified = true;
    const unknown: Response = await usePasskey(
      new Visitor(),
      new FakePasskey(SITE),
    );
    assert.equal(unknown.status, 401);
    assert.match(await unknown.text(), /doesn't know this passkey/);
    const fake: FakePasskey = new FakePasskey("https://evil.example");
    assert.equal((await addPasskey(visitor, fake)).status, 400);

    // Not with an answer that was used before.
    const options: { challenge: string } = await other.json(
      "GET",
      "/auth/passkey/generate-authenticate-options",
    );
    const response: object = passkey.signIn(options);
    const verify = "/auth/passkey/verify-authentication";
    assert.equal(await status(other, "POST", verify, { response }), 200);
    assert.equal(await status(other, "POST", verify, { response }), 400);

    await admin.send("PATCH", `/users/${id}`, { blocked: true });
    const blocked: Visitor = new Visitor();
    assert.equal((await usePasskey(blocked, passkey)).status, 403);
    assert.equal(await blocked.account(), null);
    await admin.send("PATCH", `/users/${id}`, { blocked: false });

    await visitor.signIn("KeyUser");
    const [stranger] = await newUser("Stranger");
    const path = `/account/passkeys/${added.id}`;
    assert.equal(await status(stranger, "DELETE", path), 404);
    assert.equal(await status(other, "DELETE", path), 401);
    const mine: Visitor = new Visitor();
    await usePasskey(mine, passkey);
    assert.equal(await status(mine, "DELETE", path), 204);
    assert.equal((await usePasskey(new Visitor(), passkey)).status, 401);
  });

  void test("ways in only change soon after signing in", async () => {
    const [visitor] = await newUser("LongAgo");
    await link(visitor, "discord", "4001");
    const passkey: FakePasskey = new FakePasskey(SITE);
    await addPasskey(visitor, passkey);
    const [added] = (await methods(visitor)).passkeys;
    await letTimePass();
    for (const [method, path, body] of [
      ["POST", "/auth/link-social", { provider: "google" }],
      ["GET", "/auth/passkey/generate-register-options"],
      ["DELETE", "/account/providers/discord"],
      ["DELETE", `/account/passkeys/${added?.id ?? ""}`],
      ["PUT", "/account/password", { password: PASSWORD }],
    ] as [string, string, object?][]) {
      const response: Response = await visitor.send(method, path, body);
      assert.equal(response.status, 403, path);
      assert.match(await response.text(), /sign out and in again/, path);
    }
    // The rest goes on.
    assert.equal((await visitor.account())?.username, "LongAgo");
  });

  void test("everything goes with a deleted account", async () => {
    // The admin's session is from two days ago by now, which is fine for this.
    const [visitor, { id }] = await newUser("Everything");
    await turnOn(visitor);
    await link(visitor, "google", "sub-gone");
    await addPasskey(visitor, new FakePasskey(SITE));
    assert.equal(await status(admin, "DELETE", `/users/${id}`), 204);
    for (const table of ["account", "passkey", "twoFactor", "session"]) {
      const rows = await onDatabase(
        `select 1 from "${table}" where "userId" = $1`,
        [id],
      );
      assert.equal(rows.length, 0, table);
    }
    const again: Visitor = new Visitor();
    assert.equal(
      await goThrough(again, "google", "sub-gone"),
      "/account?new=1&next=%2Frooms%2Fabc",
    );
  });
});
