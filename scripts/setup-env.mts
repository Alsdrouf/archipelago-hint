import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/** Adds the settings that .env doesn't have yet, with random passwords. */
const FILE = ".env";

const defaults: Record<string, () => string> = {
  AUTH_SECRET: (): string => randomBytes(32).toString("hex"),
  INTERNAL_SECRET: (): string => randomBytes(32).toString("hex"),
  POSTGRES_PASSWORD: (): string => randomBytes(24).toString("hex"),
  ADMIN_USERNAME: (): string => "admin",
  ADMIN_PASSWORD: (): string => randomBytes(9).toString("base64url"),
};

const text: string = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const present: NodeJS.Dict<string> = parseEnv(text);
const missing: string[] = Object.entries(defaults)
  .filter(([name]: [string, () => string]): boolean => !present[name])
  .map(([name, make]: [string, () => string]): string => `${name}=${make()}`);

if (missing.length > 0) {
  const separator: string = text === "" || text.endsWith("\n") ? "" : "\n";
  // Only for this user, where the system supports it.
  appendFileSync(FILE, `${separator}${missing.join("\n")}\n`, { mode: 0o600 });
  console.log(
    `Added random passwords to ${FILE}. The first admin's name and password are there too.`,
  );
}
