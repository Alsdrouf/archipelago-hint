import { readFileSync } from "node:fs";
import { createSecureContext } from "node:tls";

import * as z from "zod";

import { internalHeaders } from "../shared/internal.guard.js";
import { readGatewayConfig, type GatewayConfig } from "./config.js";
import { Gateway, type Target } from "./gateway.js";

const REPORT_EVERY_MS = 60_000;
const API_TIMEOUT_MS = 60_000;

const config: GatewayConfig = readGatewayConfig(process.env);
const target: z.ZodType<Target> = z.object({
  host: z.string(),
  port: z.number(),
});

const ask = (action: "open" | "active"): Promise<Response> =>
  fetch(new URL(`/internal/room/${action}`, config.apiUrl), {
    method: "POST",
    headers: internalHeaders(config.secret),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

const gateway: Gateway = new Gateway({
  openRoom: async (): Promise<Target | null> => {
    const response: Response = await ask("open");
    if (response.status === 404 || response.status === 409) return null;
    if (!response.ok)
      throw new Error(`The API said ${String(response.status)}`);
    return target.parse(await response.json());
  },
  secureContext: config.certificate
    ? createSecureContext({
        cert: readFileSync(config.certificate.certFile),
        key: readFileSync(config.certificate.keyFile),
      })
    : null,
  isBehindProxy: config.isBehindProxy,
});
await gateway.listen(config.port);
console.log(`The room is on port ${String(config.port)}.`);

// The room doesn't go to sleep while someone is in it.
const timer: NodeJS.Timeout = setInterval((): void => {
  if (!gateway.isActive()) return;
  ask("active").catch((error: unknown): void =>
    console.error("Couldn't report that the room is active:", error),
  );
}, REPORT_EVERY_MS);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, (): void => {
    clearInterval(timer);
    gateway.close();
    process.exit(0);
  });
}
