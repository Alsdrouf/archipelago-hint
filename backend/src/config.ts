import * as z from "zod";

import { PASSWORD_MAX, PASSWORD_MIN } from "./contract.js";

/** Docker Compose passes settings that are not set as empty text. */
const optional = <T extends z.ZodType>(
  schema: T,
): z.ZodPreprocess<z.ZodOptional<T>> =>
  z.preprocess(
    (value: unknown): unknown => (value === "" ? undefined : value),
    z.optional(schema),
  );

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "must have at least 32 characters"),
  SITE_URL: optional(z.url({ protocol: /^https?$/ })),
  ADMIN_USERNAME: optional(z.string()),
  ADMIN_PASSWORD: optional(z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)),
});

export type Config = {
  port: number;
  databaseUrl: string;
  authSecret: string;
  /** Without a path, such as https://hints.example.com. */
  siteOrigin: string;
  /** Made at the first start, when there is no admin yet. */
  firstAdmin: { username: string; password: string } | null;
};

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only names and reasons, as the values are secrets.
    const problems: string = result.error.issues
      .map((issue): string => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Some settings are missing or wrong.\n${problems}`);
  }
  const values = result.data;
  return {
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    authSecret: values.AUTH_SECRET,
    siteOrigin: new URL(values.SITE_URL ?? "http://localhost:3000").origin,
    firstAdmin:
      values.ADMIN_USERNAME !== undefined && values.ADMIN_PASSWORD !== undefined
        ? { username: values.ADMIN_USERNAME, password: values.ADMIN_PASSWORD }
        : null,
  };
}
