import type { IncomingMessage, Server } from "node:http";
import { connect, type Socket } from "node:net";
import type { Duplex } from "node:stream";

import type { Config } from "../config.js";

/** All that a room needs to know about the browser's connection. */
const PASSED_HEADERS: readonly string[] = [
  "sec-websocket-key",
  "sec-websocket-version",
  "sec-websocket-extensions",
  "sec-websocket-protocol",
];

/**
 * Lets the pages of this website reach a room through the website's own
 * address, as browsers don't allow unencrypted connections from encrypted pages.
 * It goes to the same place as a game client, so it allows nothing more.
 */
export function serveRoomSockets(
  server: Server,
  { rooms: { addresses, gatewayHost } }: Config,
): void {
  server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
      socket.on("error", (): void => void socket.destroy());
      const match: RegExpExecArray | null = /^\/api\/socket\/(\d{1,5})$/.exec(
        request.url ?? "",
      );
      const port = Number(match?.[1]);
      if (!match || port < addresses.firstPort || port > addresses.lastPort) {
        socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        return;
      }

      const gateway: Socket = connect({ host: gatewayHost, port });
      gateway.on("error", (): void => void socket.destroy());
      gateway.on("close", (): void => void socket.destroy());
      socket.on("close", (): void => void gateway.destroy());
      const headers: string[] = PASSED_HEADERS.flatMap(
        (name: string): string[] => {
          const value: string | string[] | undefined = request.headers[name];
          return typeof value === "string" ? [`${name}: ${value}`] : [];
        },
      );
      gateway.write(
        [
          "GET / HTTP/1.1",
          `Host: ${gatewayHost}:${String(port)}`,
          "Connection: Upgrade",
          "Upgrade: websocket",
          ...headers,
          "",
          "",
        ].join("\r\n"),
      );
      gateway.write(head);
      gateway.setNoDelay(true);
      gateway.pipe(socket).pipe(gateway);
    },
  );
}
