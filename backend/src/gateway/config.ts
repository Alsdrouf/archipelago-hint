import * as z from "zod";

import { optional, port, readSettings, secret } from "../shared/settings.js";

export type GatewayConfig = {
  apiUrl: string;
  secret: string;
  port: number;
  /** Whether all connections come through one, which adds the visitor's address. */
  isBehindProxy: boolean;
  /** Files with a certificate and its key, to also take encrypted connections. */
  certificate: { certFile: string; keyFile: string } | null;
};

const schema = z.object({
  API_URL: z.url(),
  INTERNAL_SECRET: secret,
  ROOM_PORT: port,
  ROOM_BEHIND_PROXY: optional(z.stringbool()),
  ROOM_CERT: optional(z.string()),
  ROOM_CERT_KEY: optional(z.string()),
});

export function readGatewayConfig(env: NodeJS.ProcessEnv): GatewayConfig {
  const values = readSettings(schema, env);
  return {
    apiUrl: values.API_URL,
    secret: values.INTERNAL_SECRET,
    port: values.ROOM_PORT,
    isBehindProxy: values.ROOM_BEHIND_PROXY ?? false,
    certificate:
      values.ROOM_CERT !== undefined
        ? {
            certFile: values.ROOM_CERT,
            keyFile: values.ROOM_CERT_KEY ?? values.ROOM_CERT,
          }
        : null,
  };
}
