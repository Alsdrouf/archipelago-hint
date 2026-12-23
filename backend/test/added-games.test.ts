import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import type { Apworld } from "../src/contract.js";
import { startRunner, stopRunner, uploads, worlds } from "./fake-runner.js";
import {
  admin,
  moderator,
  newUser,
  startSite,
  stopSite,
  type Visitor,
} from "./site.js";

await describe("added games", () => {
  let alice: Visitor;
  let bob: Visitor;
  let host: Visitor;

  const list = (visitor: Visitor): Promise<Apworld[]> =>
    visitor.json("GET", "/apworlds");
  const names = async (visitor: Visitor): Promise<string[]> =>
    (await list(visitor)).map(({ fileName }: Apworld): string => fileName);
  const find = async (module: string, state = "pending"): Promise<Apworld> => {
    const found: Apworld | undefined = (await list(admin)).find(
      (one: Apworld): boolean =>
        one.fileName === `${module}.apworld` && one.state === state,
    );
    assert.ok(found, `${module} is not listed`);
    return found;
  };
  const send = async (
    visitor: Visitor,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<number> => (await visitor.send(method, path, body)).status;
  const decide = async (
    visitor: Visitor,
    module: string,
    body: object,
  ): Promise<number> =>
    send(
      visitor,
      "POST",
      `/apworlds/${(await find(module)).id}/decision`,
      body,
    );

  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
    [alice] = await newUser("Alice");
    [bob] = await newUser("Bob");
    host = await moderator("Host");
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("a file waits until an admin approves it", async () => {
    assert.equal(await send(alice, "POST", "/apworlds", "bad"), 422);
    assert.equal(await send(alice, "POST", "/apworlds", "first"), 204);
    assert.deepEqual(await names(alice), ["first.apworld"]);
    assert.deepEqual(await names(bob), []);
    const { id } = await find("first");
    assert.equal(await send(bob, "GET", `/apworlds/${id}/file`), 403);
    assert.equal(await send(alice, "GET", `/apworlds/${id}/file`), 200);
    for (const visitor of [alice, host]) {
      assert.equal(await decide(visitor, "first", { isApproved: true }), 403);
    }
    assert.ok(!worlds.has("first"));

    assert.equal(await decide(admin, "first", { isApproved: true }), 204);
    assert.ok(worlds.has("first"));
    assert.equal(uploads.size, 0);
    const [game]: Apworld[] = await list(bob);
    assert.equal(game?.game, "Game first");
    assert.equal(game.isOwn, false);
    const file: Response = await bob.send("GET", `/apworlds/${id}/file`);
    assert.equal(file.status, 200);
    assert.match(
      file.headers.get("content-disposition") ?? "",
      /attachment.*first\.apworld/,
    );
    assert.equal(await send(alice, "DELETE", `/apworlds/${id}`), 403);
  });

  void test("a new version replaces the old one", async () => {
    await send(bob, "POST", "/apworlds", "first");
    assert.equal(await decide(admin, "first", { isApproved: true }), 204);
    assert.deepEqual(await names(alice), ["first.apworld"]);
    const { id, isOwn } = await find("first", "approved");
    assert.equal(isOwn, false);
    assert.equal(await send(admin, "DELETE", `/apworlds/${id}`), 204);
    assert.ok(!worlds.has("first"));
  });

  void test("one that doesn't work keeps waiting", async () => {
    await send(alice, "POST", "/apworlds", "broken");
    assert.equal(await decide(admin, "broken", { isApproved: true }), 422);
    assert.equal(
      await decide(admin, "broken", { isApproved: false, note: "Broken" }),
      204,
    );
    const [rejected]: Apworld[] = await list(alice);
    assert.equal(rejected?.state, "rejected");
    assert.equal(rejected.note, "Broken");
    assert.equal(uploads.size, 0);
    const path = `/apworlds/${rejected.id}`;
    assert.equal(await send(alice, "GET", `${path}/file`), 404);
    assert.equal(await send(bob, "DELETE", path), 403);
    assert.equal(
      await send(admin, "POST", `${path}/decision`, { isApproved: true }),
      409,
    );
    assert.equal(await send(alice, "DELETE", path), 204);
  });

  void test("nobody can fill the list", async () => {
    for (let index = 0; index < 5; index += 1) {
      const name = `many${String(index)}`;
      assert.equal(await send(bob, "POST", "/apworlds", name), 204);
    }
    assert.equal(await send(bob, "POST", "/apworlds", "more"), 409);
  });

  void test("only admins see and change ROMs", async () => {
    for (const visitor of [alice, host]) {
      assert.equal(await send(visitor, "GET", "/roms"), 403);
      assert.equal(await send(visitor, "POST", "/roms?name=x", "rom"), 403);
      assert.equal(await send(visitor, "DELETE", "/roms/zelda.rom"), 403);
    }
    assert.equal(await send(admin, "GET", "/roms"), 200);
    assert.equal(await send(admin, "POST", "/roms?name=x", "rom"), 200);
    assert.equal(await send(admin, "DELETE", "/roms/zelda.rom"), 204);
  });
});
