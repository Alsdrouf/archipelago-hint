import { connect, type Socket } from "node:net";

import { NextResponse, type NextRequest, type ProxyConfig } from "next/server";

export const config: ProxyConfig = { matcher: "/api/:path*" };

/** The API is right next to this server, so connecting takes a few milliseconds. */
const CONNECT_MS = 1000;
/** How long to go by the last answer, so that few requests have to wait for one. */
const KEEP_MS = 3000;

let lastCheck: { isUp: Promise<boolean>; until: number } | null = null;

/**
 * Whether something listens there. An API that is only slow counts too, as the system
 * accepts connections for it.
 */
function canConnect(apiUrl: string): Promise<boolean> {
  const { hostname, port, protocol }: URL = new URL(apiUrl);
  return new Promise<boolean>((resolve): void => {
    const socket: Socket = connect({
      host: hostname.replace(/^\[|\]$/g, ""),
      port: Number(port) || (protocol === "https:" ? 443 : 80),
    });
    const finish = (isUp: boolean): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(isUp);
    };
    // Looking up the name of a server that is gone takes seconds on its own.
    const timer: ReturnType<typeof setTimeout> = setTimeout(
      (): void => finish(false),
      CONNECT_MS,
    );
    socket.once("connect", (): void => finish(true));
    socket.on("error", (): void => finish(false));
  });
}

/** Asks once for all requests that come in the meantime. */
function isApiUp(apiUrl: string): Promise<boolean> {
  const now: number = Date.now();
  if (lastCheck === null || lastCheck.until < now) {
    lastCheck = { isUp: canConnect(apiUrl), until: now + KEEP_MS };
  }
  return lastCheck.isUp;
}

/**
 * Passes /api on to the API server, so that browsers only need this website.
 * The address is read when it runs, so one image works everywhere. Without it,
 * the website works as before, just without hosting games.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const apiUrl: string | undefined = process.env.API_URL;
  if (!apiUrl) {
    return NextResponse.json(
      { message: "This website doesn't host games." },
      { status: 404 },
    );
  }
  // Otherwise each request, and so the page, would wait until connecting fails.
  // Next.js can't answer WebSockets from here, and would leave them open for good.
  const isWebSocket: boolean =
    request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (!isWebSocket && !(await isApiUp(apiUrl))) {
    return NextResponse.json(
      {
        message: "The server for games can't be reached now. Try again later.",
      },
      { status: 503 },
    );
  }

  const headers: Headers = new Headers(request.headers);
  headers.set("x-client-address", clientAddress(request));
  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(new URL(pathname + search, apiUrl), {
    request: { headers },
  });
}

/**
 * The last address is the one added by the server closest to us. Visitors can
 * put anything in the ones before it.
 */
function clientAddress(request: NextRequest): string {
  const addresses: string | null = request.headers.get("x-forwarded-for");
  return addresses?.split(",").at(-1)?.trim() ?? "";
}
