import assert from "node:assert/strict";
import {
  connect,
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from "node:net";
import { after, before, describe, test } from "node:test";

import {
  Gateway,
  MAX_PER_PERSON,
  type Target,
} from "../src/gateway/gateway.js";

const HANDSHAKE =
  "GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n";

/** Stands in for a room. It sends back what it gets. */
const room: Server = createServer((socket: Socket): void => {
  socket.on("error", (): void => undefined);
  socket.pipe(socket);
});

async function freePort(): Promise<number> {
  const server: Server = createServer();
  await new Promise<void>((resolve): void => void server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>(
    (resolve): void => void server.close((): void => resolve()),
  );
  return port;
}

/** Sends something, and returns what came back once the text is in it. */
function talk(
  port: number,
  parts: (string | Buffer)[],
  until: string,
): Promise<string> {
  return new Promise<string>((resolve, reject): void => {
    let received = "";
    const socket: Socket = connect(port, "127.0.0.1");
    const finish = (): void => {
      socket.destroy();
      resolve(received);
    };
    socket.setTimeout(5000, (): void => {
      socket.destroy();
      reject(new Error(`Only received: ${received}`));
    });
    socket.on("error", (): void => undefined);
    socket.on("close", finish);
    socket.on("data", (chunk: Buffer): void => {
      received += chunk.toString();
      if (until !== "" && received.includes(until)) finish();
    });
    void (async (): Promise<void> => {
      for (const part of parts) {
        socket.write(part);
        await new Promise<void>((done): void => void setTimeout(done, 20));
      }
    })();
  });
}

await describe("gateway", () => {
  let port: number;
  let target: Target | null = null;
  let opened = 0;
  const gateway: Gateway = new Gateway({
    openRoom: (): Promise<Target | null> => {
      opened += 1;
      return Promise.resolve(target);
    },
    secureContext: null,
    isBehindProxy: true,
  });

  before(async (): Promise<void> => {
    await new Promise<void>((resolve): void => {
      room.listen(0, "127.0.0.1", resolve);
    });
    port = await freePort();
    await gateway.listen(port);
  });
  after((): void => {
    gateway.close();
    room.close();
  });

  void test("only a WebSocket wakes a room", async () => {
    const web: string = await talk(port, ["GET / HTTP/1.1\r\n\r\n"], "");
    assert.match(web, /^HTTP\/1\.1 426/);
    assert.equal(await talk(port, [Buffer.from([0x16, 3, 1, 0, 5])], ""), "");
    assert.equal(opened, 0);
  });

  void test("says when there is no room", async () => {
    assert.match(await talk(port, [HANDSHAKE], ""), /^HTTP\/1\.1 404/);
    assert.equal(opened, 1);
  });

  void test("connects both sides, also when the request comes in pieces", async () => {
    target = { host: "127.0.0.1", port: (room.address() as AddressInfo).port };
    const pieces: string[] = [HANDSHAKE.slice(0, 9), HANDSHAKE.slice(9)];
    const answer: string = await talk(port, [...pieces, "more"], "more");
    assert.equal(answer, `${HANDSHAKE}more`);
  });

  void test("one person can't take all connections", async () => {
    target = { host: "127.0.0.1", port: (room.address() as AddressInfo).port };
    // Only the last address counts, as the proxy adds it.
    const from = (address: string): string =>
      HANDSHAKE.replace("Host", `X-Forwarded-For: 1.1.1.1, ${address}\r\nHost`);
    const sockets: Socket[] = [];
    for (let i = 0; i < MAX_PER_PERSON; i += 1) {
      const socket: Socket = connect(port, "127.0.0.1");
      socket.on("error", (): void => undefined);
      socket.write(from(`2001:db8::${i.toString(16)}`));
      await new Promise<void>(
        (done): void => void socket.once("data", () => done()),
      );
      sockets.push(socket);
    }
    assert.match(
      await talk(port, [from("2001:db8::ffff")], ""),
      /^HTTP\/1\.1 429/,
    );
    assert.match(await talk(port, [from("198.51.100.7")], "Host"), /^GET/);
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((done): void => void setTimeout(done, 100));
    assert.match(await talk(port, [from("2001:db8::1")], "Host"), /^GET/);
  });

  void test("waits for a room that is still starting", async () => {
    const later: number = await freePort();
    target = { host: "127.0.0.1", port: later };
    const slow: Server = createServer((socket: Socket): void => {
      socket.end("ready");
    });
    setTimeout((): void => void slow.listen(later, "127.0.0.1"), 500);
    assert.equal(await talk(port, [HANDSHAKE], "ready"), "ready");
    slow.close();
    await new Promise<void>((done): void => void setTimeout(done, 50));
    assert.equal(gateway.isActive(), false);
  });
});
