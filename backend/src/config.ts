import { isIP } from "node:net";

import * as z from "zod";

import { PASSWORD_MAX, PASSWORD_MIN, type RoomAddresses } from "./contract.js";
import {
  optional,
  portRange,
  readSettings,
  secret,
} from "./shared/settings.js";

type ProviderKeys = { clientId: string; clientSecret: string };

export type Config = {
  port: number;
  databaseUrl: string;
  authSecret: string;
  /** Without a path, such as https://hints.example.com. */
  siteOrigin: string;
  signIn: {
    /** Null when it isn't set up. */
    google: ProviderKeys | null;
    discord: ProviderKeys | null;
    /** Browsers only allow them on sites with HTTPS and a name. */
    hasPasskeys: boolean;
  };
  /** Made at the first start, when there is no admin yet. */
  firstAdmin: { username: string; password: string } | null;
  rooms: {
    addresses: RoomAddresses;
    /** Shared with the runner and the gateway. */
    secret: string;
    runnerUrl: string;
    gatewayHost: string;
    /** Rooms without anyone connected go to sleep after this. 0 is never. */
    sleepAfterMinutes: number;
  };
};

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: secret,
  SITE_URL: optional(z.url({ protocol: /^https?$/ })),
  ADMIN_USERNAME: optional(z.string()),
  ADMIN_PASSWORD: optional(z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)),
  GOOGLE_CLIENT_ID: optional(z.string()),
  GOOGLE_CLIENT_SECRET: optional(z.string()),
  DISCORD_CLIENT_ID: optional(z.string()),
  DISCORD_CLIENT_SECRET: optional(z.string()),
  INTERNAL_SECRET: secret,
  RUNNER_URL: z.url(),
  GATEWAY_HOST: z.string().min(1),
  ROOM_DOMAIN: optional(z.string().regex(/^[\w.-]+$/)),
  ROOM_PORTS: portRange,
  ROOM_SLEEP_MINUTES: z.coerce.number().int().min(0).default(120),
});

function toKeys(
  provider: "GOOGLE" | "DISCORD",
  clientId: string | undefined,
  clientSecret: string | undefined,
): ProviderKeys | null {
  if (clientId === undefined && clientSecret === undefined) return null;
  if (clientId === undefined || clientSecret === undefined) {
    throw new Error(
      `Set both ${provider}_CLIENT_ID and ${provider}_CLIENT_SECRET, or neither.`,
    );
  }
  return { clientId, clientSecret };
}

function allowsPasskeys({ protocol, hostname }: URL): boolean {
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
  return (
    protocol === "https:" && !hostname.startsWith("[") && isIP(hostname) === 0
  );
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const values = readSettings(schema, env);
  const site: URL = new URL(values.SITE_URL ?? "http://localhost:3000");
  return {
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    authSecret: values.AUTH_SECRET,
    siteOrigin: site.origin,
    signIn: {
      google: toKeys(
        "GOOGLE",
        values.GOOGLE_CLIENT_ID,
        values.GOOGLE_CLIENT_SECRET,
      ),
      discord: toKeys(
        "DISCORD",
        values.DISCORD_CLIENT_ID,
        values.DISCORD_CLIENT_SECRET,
      ),
      hasPasskeys: allowsPasskeys(site),
    },
    firstAdmin:
      values.ADMIN_USERNAME !== undefined && values.ADMIN_PASSWORD !== undefined
        ? { username: values.ADMIN_USERNAME, password: values.ADMIN_PASSWORD }
        : null,
    rooms: {
      addresses: {
        domain: values.ROOM_DOMAIN ?? site.hostname,
        firstPort: values.ROOM_PORTS.first,
        lastPort: values.ROOM_PORTS.last,
      },
      secret: values.INTERNAL_SECRET,
      runnerUrl: values.RUNNER_URL,
      gatewayHost: values.GATEWAY_HOST,
      sleepAfterMinutes: values.ROOM_SLEEP_MINUTES,
    },
  };
}

/** NestJS can't inject by type here, as it is not a class. */
export const CONFIG = Symbol("CONFIG");
