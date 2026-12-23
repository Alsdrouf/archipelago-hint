/** Stands in for the servers of Google and Discord. Codes are "who" to sign in. */

const realFetch: typeof fetch = globalThis.fetch;

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

const encode = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const discordNames: Record<string, string> = {
  "1001": "disco.dan",
  "1002": "disco.dan",
  "1003": "ü",
};

export function fakeProviders(): void {
  globalThis.fetch = async (input, init): Promise<Response> => {
    const request: Request = new Request(input, init);
    const { hostname, pathname } = new URL(request.url);
    if (hostname === "127.0.0.1") return realFetch(input, init);
    const code: string | null = pathname.endsWith("token")
      ? new URLSearchParams(await request.text()).get("code")
      : null;
    if (code === "wrong") {
      return new Response('{"error":"invalid_grant"}', { status: 400 });
    }
    if (hostname === "oauth2.googleapis.com") {
      const claims = { sub: code, name: "Real Name", email: "me@gmail.com" };
      return json({
        access_token: "secret-token",
        token_type: "Bearer",
        id_token: `${encode({ alg: "RS256" })}.${encode(claims)}.signature`,
      });
    }
    if (hostname === "discord.com" && code !== null) {
      return json({ access_token: code, token_type: "Bearer" });
    }
    if (hostname === "discord.com") {
      const id: string = (request.headers.get("authorization") ?? "").slice(7);
      return json({
        id,
        username: discordNames[id],
        global_name: "Dan",
        discriminator: "0",
        avatar: null,
      });
    }
    throw new Error(`Nothing should ask ${hostname}.`);
  };
}

export function realProviders(): void {
  globalThis.fetch = realFetch;
}
