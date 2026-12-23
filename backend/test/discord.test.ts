import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import type { DiscordChange, DiscordResponse } from "../src/contract.js";
import {
  writeMessage,
  type RoomEvent,
} from "../src/discord/discord.service.js";
import { events, startRunner, stopRunner } from "./fake-runner.js";
import { Visitor, admin, startSite, stopSite } from "./site.js";

const WEBHOOK = "https://discord.com/api/webhooks/123/a_secret-token";
const found = { item: "Sword", location: "Cave", finder: "Al", receiver: "Bo" };

await describe("Discord", () => {
  const player: Visitor = new Visitor();
  const realFetch: typeof fetch = globalThis.fetch;
  const posted: { content: string; allowed_mentions: object }[] = [];
  let status = 204;

  const change = (body: DiscordChange): Promise<Response> =>
    admin.send("PUT", "/discord", body);
  const waitFor = async (count: number): Promise<void> => {
    for (let tries = 0; tries < 80 && posted.length < count; tries += 1) {
      await new Promise<void>((done): void => void setTimeout(done, 100));
    }
    assert.equal(posted.length, count);
  };

  before(async (): Promise<void> => {
    // Nothing may reach the real one.
    globalThis.fetch = async (input, init): Promise<Response> => {
      if (input !== WEBHOOK) return realFetch(input, init);
      if (status < 400) {
        assert.ok(typeof init?.body === "string");
        posted.push(JSON.parse(init.body) as (typeof posted)[number]);
      }
      return Promise.resolve(new Response(null, { status }));
    };
    await startSite({ runnerUrl: await startRunner() });
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
    globalThis.fetch = realFetch;
  });

  void test("only the admin can see and change it", async () => {
    assert.equal((await player.send("GET", "/discord")).status, 401);
    assert.equal(
      (await player.send("PUT", "/discord", { news: [] })).status,
      401,
    );
    assert.equal((await player.send("DELETE", "/discord")).status, 401);
  });

  void test("only takes addresses of Discord", async () => {
    for (const webhook of [
      "http://runner:4001/rooms",
      "https://example.com/api/webhooks/1/a",
      "https://discord.com.example.com/api/webhooks/1/a",
      "https://discord.com/api/webhooks/1/../../users",
      "https://discord.com@example.com/api/webhooks/1/a",
    ]) {
      assert.equal((await change({ webhook, news: [] })).status, 400, webhook);
    }
    assert.equal((await change({ news: ["goals"] })).status, 409);
  });

  void test("an address that doesn't work isn't kept", async () => {
    status = 404;
    assert.equal((await change({ webhook: WEBHOOK, news: [] })).status, 422);
    status = 204;
    const { isConnected } = await admin.json<DiscordResponse>(
      "GET",
      "/discord",
    );
    assert.equal(isConnected, false);
  });

  void test("tells the channel what happens, once", async () => {
    await admin.send("POST", "/rooms?name=Room&previous=keep");
    const connected: Response = await change({
      webhook: WEBHOOK,
      news: ["goals", "hints"],
    });
    assert.equal(connected.status, 204);
    const shown: string = await (await admin.send("GET", "/discord")).text();
    assert.ok(!shown.includes("a_secret-token"));
    await waitFor(1);
    events.push(
      JSON.stringify({ type: "item", ...found }),
      JSON.stringify({ type: "goal", player: "@everyone", game: "VVVVVV" }),
      "not JSON",
    );
    await waitFor(2);
    assert.match(posted[1]?.content ?? "", /^🏆 .*goal of VVVVVV!$/);
    assert.deepEqual(posted[1]?.allowed_mentions, { parse: [] });
  });

  void test("can be disconnected", async () => {
    assert.equal((await admin.send("DELETE", "/discord")).status, 204);
    const { isConnected } = await admin.json<DiscordResponse>(
      "GET",
      "/discord",
    );
    assert.equal(isConnected, false);
  });

  void test("messages stay short, and names can't format them", () => {
    const item: RoomEvent = { type: "item", ...found };
    assert.equal(writeMessage([item], ["goals"]), null);
    const long: RoomEvent = { ...item, item: "*".repeat(190) };
    const message: string =
      writeMessage(new Array<RoomEvent>(200).fill(long), ["items"]) ?? "";
    assert.ok(message.length <= 2000);
    assert.match(message, /… and \d+ more$/);
    assert.match(
      writeMessage([{ ...item, item: "[a](http://b)" }], ["items"]) ?? "",
      /\*\*\\\[a\\\]\\\(http\\:\/\/b\\\)\*\*/,
    );
  });
});
