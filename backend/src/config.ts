import { isIP } from "node:net";

import * as z from "zod";

import { PASSWORD_MAX, PASSWORD_MIN, type RoomAddress } from "./contract.js";
import { optional, port, readSettings, secret } from "./shared/settings.js";

export type Config = {
  port: number;
  databaseUrl: string;
  authSecret: string;
  /** Without a path, such as https://hints.example.com. */
  siteOrigin: string;
  /** Browsers only allow them on sites with HTTPS and a name. */
  hasPasskeys: boolean;
  /** For the admin account, which is made at the first start. */
  adminPassword: string | null;
  rooms: {
    address: RoomAddress;
    /** Shared with the runner and the gateway. */
    secret: string;
    runnerUrl: string;
    gatewayHost: string;
    /** Where the gateway listens. A reverse proxy can have another port for games. */
    gatewayPort: number;
    /** Rooms without anyone connected go to sleep after this. 0 is never. */
    sleepAfterMinutes: number;
  };
};

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: secret,
  SITE_URL: optional(z.url({ protocol: /^https?$/ })),
  ADMIN_PASSWORD: optional(z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)),
  INTERNAL_SECRET: secret,
  RUNNER_URL: z.url(),
  GATEWAY_HOST: z.string().min(1),
  ROOM_DOMAIN: optional(z.string().regex(/^[\w.-]+$/)),
  ROOM_PORT: port,
  ROOM_PUBLIC_PORT: optional(port),
  ROOM_SLEEP_MINUTES: z.coerce.number().int().min(0).default(120),
});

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
    hasPasskeys: allowsPasskeys(site),
    adminPassword: values.ADMIN_PASSWORD ?? null,
    rooms: {
      address: {
        domain: values.ROOM_DOMAIN ?? site.hostname,
        port: values.ROOM_PUBLIC_PORT ?? values.ROOM_PORT,
      },
      secret: values.INTERNAL_SECRET,
      runnerUrl: values.RUNNER_URL,
      gatewayHost: values.GATEWAY_HOST,
      gatewayPort: values.ROOM_PORT,
      sleepAfterMinutes: values.ROOM_SLEEP_MINUTES,
    },
  };
}

/** NestJS can't inject by type here, as it is not a class. */
export const CONFIG = Symbol("CONFIG");
