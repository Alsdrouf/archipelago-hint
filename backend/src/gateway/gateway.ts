import { connect, createServer, type Server, type Socket } from "node:net";
import { TLSSocket, type SecureContext } from "node:tls";

import { networkOf } from "../shared/address.js";

/** Encrypted connections start with this byte. */
const TLS_HANDSHAKE = 0x16;
const MAX_HEAD_BYTES = 16 * 1024;
const HEAD_TIMEOUT_MS = 10_000;
/** A room that was asleep has to load its game first. */
const ROOM_READY_MS = 30_000;
const RETRY_MS = 200;
const MAX_CONNECTIONS = 500;
/** Enough for a home where several people play several games. */
export const MAX_PER_PERSON = 50;

export type Target = { host: string; port: number };
/** Wakes the room. Null when there is none, or it was stopped. */
export type OpenRoom = () => Promise<Target | null>;

type GatewayOptions = {
  openRoom: OpenRoom;
  /** Null to only take connections that aren't encrypted. */
  secureContext: SecureContext | null;
  /** Without one, visitors could make up their address, so it isn't used. */
  isBehindProxy: boolean;
};

function refuse(socket: Socket, status: string, message: string): void {
  socket.end(
    `HTTP/1.1 ${status}\r\nContent-Type: text/plain\r\nContent-Length: ${String(Buffer.byteLength(message))}\r\nConnection: close\r\n\r\n${message}`,
  );
}

/** Reads up to the end of the request's head, which it also returns. */
function readHead(socket: Socket): Promise<Buffer | null> {
  return new Promise<Buffer | null>((resolve): void => {
    let received: Buffer = Buffer.alloc(0);
    const finish = (head: Buffer | null): void => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("close", onClose);
      socket.pause();
      resolve(head);
    };
    const onClose = (): void => finish(null);
    const onData = (chunk: Buffer): void => {
      received = Buffer.concat([received, chunk]);
      if (received.includes("\r\n\r\n")) finish(received);
      else if (received.length > MAX_HEAD_BYTES) finish(null);
    };
    const timer: NodeJS.Timeout = setTimeout(onClose, HEAD_TIMEOUT_MS);
    socket.on("data", onData);
    socket.on("close", onClose);
    // Listening isn't enough, as it was paused.
    socket.resume();
  });
}

/** Programs that scan the internet for open ports don't ask for this. */
function wantsWebSocket(head: Buffer): boolean {
  const text: string = head.toString("latin1");
  return text.startsWith("GET ") && /\r\nupgrade: *websocket *\r\n/i.test(text);
}

/** The last one is from the proxy. Visitors can put anything in the ones before it. */
function forwardedAddress(head: Buffer): string | null {
  const lines: RegExpMatchArray[] = [
    ...head.toString("latin1").matchAll(/\r\nx-forwarded-for:([^\r\n]*)/gi),
  ];
  return lines.at(-1)?.[1]?.split(",").at(-1)?.trim() || null;
}

function connectOnce({ host, port }: Target): Promise<Socket | null> {
  return new Promise<Socket | null>((resolve): void => {
    const socket: Socket = connect({ host, port });
    socket.once("connect", (): void => {
      socket.off("error", onError);
      resolve(socket);
    });
    const onError = (): void => resolve(null);
    socket.once("error", onError);
  });
}

async function connectWhenReady(
  target: Target,
  isStillWanted: () => boolean,
): Promise<Socket | null> {
  const until: number = Date.now() + ROOM_READY_MS;
  while (Date.now() < until && isStillWanted()) {
    const socket: Socket | null = await connectOnce(target);
    if (socket) return socket;
    await new Promise<void>((done): void => void setTimeout(done, RETRY_MS));
  }
  return null;
}

/** Connects two sides until either of them ends. */
function join(a: Socket, b: Socket): void {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    from.on("error", (): void => void to.destroy());
    from.on("close", (): void => void to.destroy());
    from.setNoDelay(true);
    // Notices when the other side is gone without saying so.
    from.setKeepAlive(true, 30_000);
    from.pipe(to);
  }
}

/**
 * Where the game clients connect. The container of the room can't be reached in
 * another way. When it sleeps, it wakes up first.
 */
export class Gateway {
  private readonly server: Server = createServer((socket: Socket): void => {
    // An error always closes it, which is dealt with where it matters.
    socket.on("error", (): void => undefined);
    this.receive(socket);
  });
  /** How many are connected. */
  private open = 0;
  /** The same for each person, also while they wait for the room. */
  private readonly people: Map<string, number> = new Map<string, number>();

  constructor(private readonly options: GatewayOptions) {}

  isActive(): boolean {
    return this.open > 0;
  }

  async listen(port: number): Promise<void> {
    this.server.maxConnections = MAX_CONNECTIONS;
    await new Promise<void>((resolve, reject): void => {
      this.server.once("error", reject);
      this.server.listen(port, resolve);
    });
  }

  close(): void {
    this.server.close();
  }

  private receive(socket: Socket): void {
    const timer: NodeJS.Timeout = setTimeout(
      (): void => void socket.destroy(),
      HEAD_TIMEOUT_MS,
    );
    socket.once("close", (): void => clearTimeout(timer));
    socket.once("data", (start: Buffer): void => {
      clearTimeout(timer);
      socket.pause();
      socket.unshift(start);
      if (start[0] !== TLS_HANDSHAKE) {
        void this.forward(socket);
      } else if (this.options.secureContext) {
        const secured: TLSSocket = new TLSSocket(socket, {
          isServer: true,
          secureContext: this.options.secureContext,
        });
        secured.on("error", (): void => void socket.destroy());
        void this.forward(secured);
      } else {
        // Clients try this first, and then without encryption.
        socket.destroy();
      }
    });
  }

  /** Counts the connection for whoever makes it, unless they have too many. */
  private admit(socket: Socket, head: Buffer): boolean {
    const address: string | null = this.options.isBehindProxy
      ? forwardedAddress(head)
      : null;
    if (address === null || socket.destroyed) return true;
    const person: string = networkOf(address);
    const count: number = this.people.get(person) ?? 0;
    if (count >= MAX_PER_PERSON) return false;
    this.people.set(person, count + 1);
    socket.once("close", (): void => {
      const left: number = (this.people.get(person) ?? 1) - 1;
      if (left > 0) this.people.set(person, left);
      else this.people.delete(person);
    });
    return true;
  }

  private async forward(socket: Socket): Promise<void> {
    const head: Buffer | null = await readHead(socket);
    if (!head) {
      socket.destroy();
      return;
    }
    if (!wantsWebSocket(head)) {
      refuse(
        socket,
        "426 Upgrade Required",
        "This is an Archipelago room. Connect to it with your game.\n",
      );
      return;
    }
    if (!this.admit(socket, head)) {
      refuse(socket, "429 Too Many Requests", "Too many connections.\n");
      return;
    }

    let target: Target | null;
    try {
      target = await this.options.openRoom();
    } catch (error: unknown) {
      console.error("Couldn't open the room:", error);
      refuse(socket, "503 Service Unavailable", "Try again in a moment.\n");
      return;
    }
    if (!target) {
      refuse(socket, "404 Not Found", "There is no open room here.\n");
      return;
    }
    const room: Socket | null = await connectWhenReady(
      target,
      (): boolean => !socket.destroyed,
    );
    if (!room || socket.destroyed) {
      room?.destroy();
      refuse(socket, "504 Gateway Timeout", "The room didn't start.\n");
      return;
    }

    this.open += 1;
    socket.once("close", (): void => {
      this.open -= 1;
    });
    room.write(head);
    join(socket, room);
  }
}
