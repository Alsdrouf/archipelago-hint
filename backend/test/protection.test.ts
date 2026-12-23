import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { networkOf } from "../src/shared/address.js";
import { startRunner, stopRunner } from "./fake-runner.js";
import { PASSWORD, Visitor, admin, startSite, stopSite } from "./site.js";

await describe("protection", () => {
  before(async (): Promise<void> => {
    await startSite({ runnerUrl: await startRunner() });
  });

  after(async (): Promise<void> => {
    await stopSite();
    stopRunner();
  });

  void test("every answer has the security headers", async () => {
    const visitor: Visitor = new Visitor();
    for (const response of [
      await visitor.send("GET", "/account"),
      await visitor.send("GET", "/nothing"),
      await visitor.send("GET", "/audit"),
      await visitor.send("POST", "/auth/sign-in/username", { password: "x" }),
      await visitor.send("POST", "/rooms/lobby", {}, "https://example.com"),
    ]) {
      const { headers, status } = response;
      const about = `${response.url} ${String(status)}`;
      assert.match(
        headers.get("content-security-policy") ?? "",
        /default-src 'none'/,
        about,
      );
      assert.equal(headers.get("x-content-type-options"), "nosniff", about);
      assert.equal(headers.get("x-frame-options"), "DENY", about);
      assert.equal(headers.get("x-powered-by"), null, about);
      assert.equal(
        headers.get("strict-transport-security"),
        "max-age=15552000",
        about,
      );
    }
  });

  void test("one visitor can't take all the time of the server", async () => {
    const busy: Visitor = new Visitor("192.0.2.1");
    let last = 200;
    for (let sent = 0; sent < 1100 && last !== 429; sent += 1) {
      last = (await busy.send("GET", "/nothing")).status;
    }
    assert.equal(last, 429);
    const other: Visitor = new Visitor("192.0.2.2");
    assert.equal((await other.send("GET", "/account")).status, 200);
  });

  void test("addresses of one IPv6 connection count as one", () => {
    assert.equal(
      networkOf("2001:db8:1:2::1"),
      networkOf("2001:0DB8:1:2:ffff:1:2:3"),
    );
    assert.notEqual(networkOf("2001:db8:1:2::1"), networkOf("2001:db8:1:3::1"));
    assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0");
    assert.equal(networkOf("::1"), "0:0:0:0");
    assert.notEqual(networkOf("::ffff:1.2.3.4"), networkOf("::ffff:1.2.3.5"));
    assert.equal(networkOf("1.2.3.4"), "1.2.3.4");
    assert.equal(networkOf("unknown"), "unknown");
  });

  void test("a new password always signs out everyone else", async () => {
    await admin.signIn();
    const other: Visitor = new Visitor();
    await other.signIn();
    const change = (extra: object): Promise<Response> =>
      admin.send("POST", "/auth/change-password", {
        currentPassword: PASSWORD,
        newPassword: "another-password",
        ...extra,
      });
    assert.equal((await change({})).status, 400);
    assert.equal((await change({ revokeOtherSessions: false })).status, 400);
    assert.equal(await other.isAdmin(), true);
    assert.equal((await change({ revokeOtherSessions: true })).status, 200);
    assert.equal(await other.isAdmin(), false);
    assert.equal(await admin.isAdmin(), true);
  });
});
