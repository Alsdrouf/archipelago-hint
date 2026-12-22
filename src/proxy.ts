import { NextResponse, type NextRequest, type ProxyConfig } from "next/server";

export const config: ProxyConfig = { matcher: "/api/:path*" };

/**
 * Passes /api on to the API server, so that browsers only need this website.
 * The address is read when it runs, so one image works everywhere. Without it,
 * the website works as before, just without accounts.
 */
export function proxy(request: NextRequest): NextResponse {
  const apiUrl: string | undefined = process.env.API_URL;
  if (!apiUrl) {
    return NextResponse.json(
      { message: "This website has no accounts." },
      { status: 404 },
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
