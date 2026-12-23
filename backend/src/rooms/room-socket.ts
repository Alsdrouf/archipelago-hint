import type { IncomingMessage, Server } from "node:http";
import { connect, isIP, type Socket } from "node:net";
import type { Duplex } from "node:stream";

import { CLIENT_ADDRESS_HEADER } from "../auth/request-rules.js";
import type { Config } from "../config.js";

/** All that a room needs to know about the browser's connection. */
const PASSED_HEADERS: readonly string[] = [
  "sec-websocket-key",
  "sec-websocket-version",
  "sec-websocket-extensions",
  "sec-websocket-protocol",
];

/**
 * Lets the pages of this website reach the room through the website's own
 * address, as browsers don't allow unencrypted connections from encrypted pages.
 * It goes to the same place as a game client, so it allows nothing more.
 */
export function serveRoomSockets(
  server: Server,
  { rooms: { gatewayHost, gatewayPort: port } }: Config,
): void {
  server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
      socket.on("error", (): void => void socket.destroy());
      if (request.url !== "/api/socket") {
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
      // For the limit of each person. Next.js put it there.
      const address: string =
        request.headers[CLIENT_ADDRESS_HEADER]?.toString() ?? "";
      if (isIP(address) !== 0) headers.push(`X-Forwarded-For: ${address}`);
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
