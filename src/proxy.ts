import { connect, type Socket } from "node:net";

import { NextResponse, type NextRequest, type ProxyConfig } from "next/server";

import { renderLinkPreview } from "@/lib/link-preview";

export const config: ProxyConfig = {
  matcher: [
    "/api/:path*",
    // Programs that show what a link leads to. Everyone else gets the pages directly.
    // Names with a dot are files, such as the picture they load next.
    {
      source: "/((?!api/|_next/|.*\\.).*)",
      has: [
        {
          type: "header",
          key: "user-agent",
          value:
            ".*(?:Discordbot|Twitterbot|Slackbot|facebookexternalhit|WhatsApp|TelegramBot|LinkedInBot|SkypeUriPreview|redditbot|Mastodon|Synapse|Iframely).*",
        },
      ],
    },
  ],
};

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

async function answerLinkPreview(
  { headers, nextUrl }: NextRequest,
  apiUrl: string | undefined,
): Promise<NextResponse> {
  // Behind a reverse proxy, only these tell the address that people use.
  const protocol: string =
    headers.get("x-forwarded-proto")?.split(",").at(0)?.trim() ?? "http";
  const host: string = headers.get("host") ?? nextUrl.host;
  return new NextResponse(
    await renderLinkPreview(nextUrl.pathname, `${protocol}://${host}`, apiUrl),
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

/**
 * Passes /api on to the API server, so that browsers only need this website.
 * The address is read when it runs, so one image works everywhere. Without it,
 * the website works as before, just without hosting games.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const apiUrl: string | undefined = process.env.API_URL;
  if (!request.nextUrl.pathname.startsWith("/api/")) {
    return answerLinkPreview(request, apiUrl);
  }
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
