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

const ask = (path: string, body: object): Promise<Response> =>
  fetch(new URL(`/internal/${path}`, config.apiUrl), {
    method: "POST",
    headers: {
      ...internalHeaders(config.secret),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

const gateway: Gateway = new Gateway({
  openRoom: async (port: number): Promise<Target | null> => {
    const response: Response = await ask("rooms/open", { port });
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
});
await gateway.listen(config.ports.first, config.ports.last);
console.log(
  `Rooms are on ports ${String(config.ports.first)} to ${String(config.ports.last)}.`,
);

// Rooms with someone in them don't go to sleep.
const timer: NodeJS.Timeout = setInterval((): void => {
  const ports: number[] = gateway.activePorts();
  if (ports.length === 0) return;
  ask("rooms/active", { ports }).catch((error: unknown): void =>
    console.error("Couldn't report the active rooms:", error),
  );
}, REPORT_EVERY_MS);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, (): void => {
    clearInterval(timer);
    gateway.close();
    process.exit(0);
  });
}
