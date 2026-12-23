import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import type {
  AccountResponse,
  Apworld,
  ApworldDecision,
  NewApworld,
} from "../src/contract.js";
import {
  REPORT,
  startRunner,
  stopRunner,
  uploads,
  worlds,
} from "./fake-runner.js";
import { Visitor, admin, startSite, stopSite } from "./site.js";

await describe("added games", () => {
  const player: Visitor = new Visitor();

  const list = (visitor: Visitor): Promise<Apworld[]> =>
    visitor.json("GET", "/apworlds");
  const send = async (
    visitor: Visitor,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<number> => (await visitor.send(method, path, body)).status;
  /** Sends a file, and returns its path. */
  const upload = async (visitor: Visitor, file: string): Promise<string> => {
    const response: Response = await visitor.send("POST", "/apworlds", file);
    assert.equal(response.status, 201);
    return `/apworlds/${((await response.json()) as NewApworld).id}`;
  };
  const decide = (
    path: string,
    decision: ApworldDecision,
    visitor: Visitor = admin,
  ): Promise<number> => send(visitor, "POST", `${path}/decision`, decision);
  const waiting = async (visitor: Visitor): Promise<number> =>
    (await visitor.json<AccountResponse>("GET", "/account")).waitingGames;

  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("a file of a player waits for the admin", async () => {
    const other: Visitor = new Visitor();
    assert.equal(await send(player, "POST", "/apworlds", "bad"), 422);
    const path: string = await upload(player, "first");
    const [own]: Apworld[] = await list(player);
    assert.equal(own?.state, "pending");
    assert.equal(own.isOwn, true);
    assert.equal((await list(admin))[0]?.isOwn, false);
    assert.deepEqual(await list(other), []);
    assert.ok(!worlds.has("first"));
    assert.equal(await waiting(admin), 1);
    assert.equal(await waiting(player), 0);

    // Until then, only the admin gets the file and what is in it.
    for (const visitor of [player, other]) {
      assert.equal(await send(visitor, "GET", `${path}/file`), 403);
      assert.equal(await send(visitor, "GET", `${path}/report`), 401);
      assert.equal(await decide(path, { isApproved: true }, visitor), 401);
    }
    assert.equal(await send(other, "DELETE", path), 403);
    assert.equal(await send(admin, "GET", `${path}/file`), 200);
    assert.deepEqual(await admin.json("GET", `${path}/report`), REPORT);

    assert.equal(await decide(path, { isApproved: true }), 204);
    assert.equal(await decide(path, { isApproved: true }), 409);
    assert.ok(worlds.has("first"));
    assert.equal(uploads.size, 0);
    assert.equal(await waiting(admin), 0);
    const [game]: Apworld[] = await list(other);
    assert.equal(game?.game, "Game first");
    assert.equal(game.state, "approved");
    const file: Response = await other.send("GET", `${path}/file`);
    assert.equal(file.status, 200);
    assert.match(
      file.headers.get("content-disposition") ?? "",
      /attachment.*first\.apworld/,
    );
    assert.equal(await send(player, "DELETE", path), 403);
  });

  void test("a new version replaces the old one once it is approved", async () => {
    const path: string = await upload(admin, "first");
    assert.equal((await list(player)).length, 1);
    assert.equal((await list(admin)).length, 2);
    assert.equal(await decide(path, { isApproved: true }), 204);
    const games: Apworld[] = await list(admin);
    assert.deepEqual(
      games.map(({ id }: Apworld): string => `/apworlds/${id}`),
      [path],
    );
    assert.equal(await send(admin, "DELETE", path), 204);
    assert.equal(await send(admin, "DELETE", path), 404);
    assert.ok(!worlds.has("first"));
  });

  void test("the player sees why a file was refused", async () => {
    const path: string = await upload(player, "second");
    assert.equal(
      await decide(path, { isApproved: false, note: " Too old " }),
      204,
    );
    assert.equal(uploads.size, 0);
    const [game]: Apworld[] = await list(player);
    assert.equal(game?.state, "refused");
    assert.equal(game.note, "Too old");
    assert.equal(await send(admin, "GET", `${path}/file`), 404);
    assert.equal(await send(player, "DELETE", path), 204);
    assert.deepEqual(await list(admin), []);
  });

  void test("one that doesn't work goes on waiting", async () => {
    const path: string = await upload(admin, "broken");
    assert.equal(await decide(path, { isApproved: true }), 422);
    assert.equal((await list(admin))[0]?.state, "pending");
    assert.equal(await send(admin, "DELETE", path), 204);
    assert.equal(uploads.size, 0);
  });

  void test("players can't send too many", async () => {
    const busy: Visitor = new Visitor();
    const paths: string[] = [];
    for (const name of ["one", "two", "three"]) {
      paths.push(await upload(busy, name));
    }
    assert.equal(await send(busy, "POST", "/apworlds", "four"), 409);
    assert.equal(await send(busy, "DELETE", paths[0] ?? ""), 204);
    paths[0] = await upload(busy, "four");
    for (const path of paths) await send(busy, "DELETE", path);
    for (let count = 5; count < 10; count += 1) {
      assert.equal(await send(busy, "POST", "/apworlds", "bad"), 422);
    }
    assert.equal(await send(busy, "POST", "/apworlds", "bad"), 429);
    // The admin has no limits.
    assert.equal(await send(admin, "POST", "/apworlds", "bad"), 422);
  });

  void test("only the admin sees and changes ROMs", async () => {
    assert.equal(await send(player, "GET", "/roms"), 401);
    assert.equal(await send(player, "POST", "/roms?name=x", "rom"), 401);
    assert.equal(await send(player, "DELETE", "/roms/zelda.rom"), 401);
    assert.equal(await send(admin, "GET", "/roms"), 200);
    const file = "/roms/zelda.rom/file";
    assert.equal(await send(admin, "GET", file), 404);
    assert.equal(await send(admin, "POST", "/roms?name=x", "rom"), 200);
    assert.equal(await send(player, "GET", file), 401);
    const response: Response = await admin.send("GET", file);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /attachment.*zelda\.sfc/,
    );
    assert.equal(await send(admin, "DELETE", "/roms/zelda.rom"), 204);
  });
});
