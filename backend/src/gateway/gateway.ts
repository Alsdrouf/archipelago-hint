import { connect, createServer, type Server, type Socket } from "node:net";
import { TLSSocket, type SecureContext } from "node:tls";

/** Encrypted connections start with this byte. */
const TLS_HANDSHAKE = 0x16;
const MAX_HEAD_BYTES = 16 * 1024;
const HEAD_TIMEOUT_MS = 10_000;
/** A room that was asleep has to load its game first. */
const ROOM_READY_MS = 30_000;
const RETRY_MS = 200;
const MAX_CONNECTIONS_PER_ROOM = 500;

export type Target = { host: string; port: number };
/** Wakes the room of a port. Null when there is none, or it was stopped. */
export type OpenRoom = (port: number) => Promise<Target | null>;

type GatewayOptions = {
  openRoom: OpenRoom;
  /** Null to only take connections that aren't encrypted. */
  secureContext: SecureContext | null;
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
 * Where the game clients connect. Each room has its own port here, and its
 * container can't be reached in another way. A room that sleeps wakes up first.
 */
export class Gateway {
  private readonly servers: Server[] = [];
  private readonly open: Map<number, number> = new Map<number, number>();

  constructor(private readonly options: GatewayOptions) {}

  /** The ports with someone connected. */
  activePorts(): number[] {
    return [...this.open.keys()];
  }

  async listen(first: number, last: number): Promise<void> {
    for (let port = first; port <= last; port += 1) {
      const server: Server = createServer((socket: Socket): void => {
        // An error always closes it, which is dealt with where it matters.
        socket.on("error", (): void => undefined);
        this.receive(socket, port);
      });
      server.maxConnections = MAX_CONNECTIONS_PER_ROOM;
      await new Promise<void>((resolve, reject): void => {
        server.once("error", reject);
        server.listen(port, resolve);
      });
      this.servers.push(server);
    }
  }

  close(): void {
    for (const server of this.servers) server.close();
  }

  private receive(socket: Socket, port: number): void {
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
        void this.forward(socket, port);
      } else if (this.options.secureContext) {
        const secured: TLSSocket = new TLSSocket(socket, {
          isServer: true,
          secureContext: this.options.secureContext,
        });
        secured.on("error", (): void => void socket.destroy());
        void this.forward(secured, port);
      } else {
        // Clients try this first, and then without encryption.
        socket.destroy();
      }
    });
  }

  private async forward(socket: Socket, port: number): Promise<void> {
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

    let target: Target | null;
    try {
      target = await this.options.openRoom(port);
    } catch (error: unknown) {
      console.error(`Couldn't open the room of port ${String(port)}:`, error);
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

    this.open.set(port, (this.open.get(port) ?? 0) + 1);
    socket.once("close", (): void => {
      const left: number = (this.open.get(port) ?? 1) - 1;
      if (left > 0) this.open.set(port, left);
      else this.open.delete(port);
    });
    room.write(head);
    join(socket, room);
  }
}
