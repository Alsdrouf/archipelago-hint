import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

import { readConfig } from "../src/config.js";
import type {
  AccountResponse,
  BackupCodesResponse,
  SignInMethods,
  SignInResponse,
  TwoFactorSetup,
} from "../src/contract.js";
import { FakePasskey } from "./fake-passkey.js";
import {
  PASSWORD,
  SITE,
  Visitor,
  admin,
  onDatabase,
  startSite,
  stopSite,
} from "./site.js";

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
  before((): Promise<void> => startSite());
  after(stopSite);
  // Each test starts with only the password.
  beforeEach(async (): Promise<void> => {
    await onDatabase('delete from "twoFactor"');
    await onDatabase("delete from passkey");
    await onDatabase('update "user" set "twoFactorEnabled" = false');
    await admin.signIn();
  });

  void test("the settings decide what is offered", async () => {
    const { hasPasskeys }: AccountResponse = await new Visitor().json(
      "GET",
      "/account",
    );
    assert.equal(hasPasskeys, true);
    const env = {
      DATABASE_URL: "x",
      AUTH_SECRET: "x".repeat(32),
      INTERNAL_SECRET: "x".repeat(32),
      RUNNER_URL: "http://runner",
      GATEWAY_HOST: "x",
      ROOM_PORT: "28000",
      ADMIN_PASSWORD: "",
    };
    for (const [site, isPossible] of [
      ["http://localhost:3000", true],
      ["https://hints.example.com", true],
      ["http://hints.example.com", false],
      ["https://192.168.1.4", false],
      ["https://[::1]", false],
    ] as const) {
      const config = readConfig({ ...env, SITE_URL: site });
      assert.equal(config.hasPasskeys, isPossible, site);
      assert.equal(config.adminPassword, null);
    }
    const { rooms } = readConfig({ ...env, ROOM_PUBLIC_PORT: "443" });
    assert.deepEqual([rooms.address.port, rooms.gatewayPort], [443, 28000]);
    assert.throws(() => readConfig({ ...env, ADMIN_PASSWORD: "short" }));
  });

  void test("a code is asked for after the password", async () => {
    const visitor: Visitor = admin;
    assert.equal(
      await status(visitor, "POST", "/auth/two-factor/enable", {
        password: "wrong-password",
      }),
      400,
    );
    const { totpURI }: TwoFactorSetup = await turnOn(visitor);
    assert.equal((await methods(visitor)).hasTwoFactor, true);
    assert.equal(await visitor.isAdmin(), true);

    const other: Visitor = new Visitor();
    const answer: SignInResponse = await other.json(
      "POST",
      "/auth/sign-in/username",
      { password: PASSWORD },
    );
    assert.equal(answer.twoFactorRedirect, true);
    assert.equal(await other.isAdmin(), false);
    assert.equal(await status(other, "GET", "/rooms"), 401);
    const verify = (code: string, trustDevice = false): Promise<Response> =>
      other.send("POST", "/auth/two-factor/verify-totp", { code, trustDevice });
    const wrong: Response = await verify("000000");
    assert.equal(wrong.status, 401);
    assert.match(await wrong.text(), /This code is wrong/);
    assert.equal((await verify(codeOf(totpURI), true)).status, 200);
    assert.equal(await other.isAdmin(), true);

    // This browser isn't asked again, others are.
    await other.send("POST", "/auth/sign-out", {});
    await other.signIn();
    assert.equal(await other.isAdmin(), true);
    const third: Visitor = new Visitor();
    await third.signIn();
    assert.equal(await third.isAdmin(), false);
  });

  void test("codes can't be guessed", async () => {
    const visitor: Visitor = admin;
    const { totpURI }: TwoFactorSetup = await turnOn(visitor);
    const answers: number[] = [];
    // From many addresses, always with the right password.
    for (let round = 0; round < 3; round += 1) {
      const attacker: Visitor = new Visitor();
      await attacker.signIn();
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
    await attacker.signIn();
    assert.equal(
      await status(attacker, "POST", "/auth/two-factor/verify-totp", {
        code: codeOf(totpURI),
      }),
      429,
    );
    // The browser that is signed in stays so.
    assert.equal(await visitor.isAdmin(), true);
  });

  void test("backup codes work once", async () => {
    const visitor: Visitor = admin;
    const { backupCodes }: TwoFactorSetup = await turnOn(visitor);
    const use = async (code: string): Promise<number> => {
      const other: Visitor = new Visitor();
      await other.signIn();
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
    await other.signIn();
    assert.equal(await other.isAdmin(), true);
  });

  void test("a passkey signs in without a password or code", async () => {
    const visitor: Visitor = admin;
    await turnOn(visitor);
    const passkey: FakePasskey = new FakePasskey(SITE);
    assert.equal((await addPasskey(visitor, passkey)).status, 200);
    const [added] = (await methods(visitor)).passkeys;
    assert.equal(added?.name, "My phone");

    const other: Visitor = new Visitor();
    assert.equal((await usePasskey(other, passkey)).status, 200);
    assert.equal(await other.isAdmin(), true);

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

    const path = `/account/passkeys/${added.id}`;
    assert.equal(await status(new Visitor(), "DELETE", path), 401);
    const mine: Visitor = new Visitor();
    await usePasskey(mine, passkey);
    assert.equal(await status(mine, "DELETE", path), 204);
    assert.equal(await status(mine, "DELETE", path), 404);
    assert.equal((await usePasskey(new Visitor(), passkey)).status, 401);
  });

  void test("ways in only change soon after signing in", async () => {
    const visitor: Visitor = admin;
    const passkey: FakePasskey = new FakePasskey(SITE);
    await addPasskey(visitor, passkey);
    const [added] = (await methods(visitor)).passkeys;
    await letTimePass();
    for (const [method, path, body] of [
      ["GET", "/auth/passkey/generate-register-options"],
      ["DELETE", `/account/passkeys/${added?.id ?? ""}`],
    ] as [string, string, object?][]) {
      const response: Response = await visitor.send(method, path, body);
      assert.equal(response.status, 403, path);
      assert.match(await response.text(), /sign out and in again/, path);
    }
    // The rest goes on.
    assert.equal(await visitor.isAdmin(), true);
  });

  void test("the log tells each step, and how it was done", async () => {
    await onDatabase("delete from audit");
    const setup: TwoFactorSetup = await turnOn(admin);
    const other: Visitor = new Visitor();
    await other.signIn();
    await other.send("POST", "/auth/two-factor/verify-totp", {
      code: "000000",
    });
    await other.send("POST", "/auth/two-factor/verify-totp", {
      code: codeOf(setup.totpURI, 1),
    });
    const passkey: FakePasskey = new FakePasskey(SITE);
    await addPasskey(admin, passkey);
    await usePasskey(new Visitor(), passkey);
    const [saved] = (await methods(admin)).passkeys;
    await admin.send("DELETE", `/account/passkeys/${saved?.id ?? ""}`);
    const rows = await onDatabase(
      "select actor, action, detail from audit order by id",
    );
    assert.deepEqual(
      rows.map(
        ({ actor, action, detail }) =>
          `${String(actor)} ${String(action)} ${String(detail).split(",")[0] ?? ""}`,
      ),
      [
        "admin two-factor.on Not a known browser",
        "visitor sign-in.password Not a known browser",
        "visitor sign-in.failed Code",
        "admin sign-in Code",
        "admin passkey.add My phone",
        "admin sign-in Passkey",
        "admin passkey.remove null",
      ],
    );
  });
});
