import { randomInt } from "node:crypto";

import type { Kysely } from "kysely";

import { USERNAME_MAX, USERNAME_MIN } from "../contract.js";
import type { Database } from "../database/database.js";

/** For people whose name isn't known. They are asked for one. */
export const UNKNOWN_NAME = "player";
const DIGITS = 5;

/** A name that nobody has yet, as close as possible to the wanted one. */
export async function findFreeUsername(
  database: Kysely<Database>,
  wanted: string,
): Promise<string> {
  const cleaned: string = wanted
    .replace(/[^\w.-]/g, "")
    .slice(0, USERNAME_MAX - DIGITS - 1);
  const base: string = cleaned.length < USERNAME_MIN ? UNKNOWN_NAME : cleaned;
  let name: string = base;
  for (;;) {
    if (name !== UNKNOWN_NAME) {
      const taken = await database
        .selectFrom("user")
        .select("id")
        .where("username", "=", name.toLowerCase())
        .executeTakeFirst();
      if (!taken) return name;
    }
    name = `${base}-${String(randomInt(10 ** (DIGITS - 1), 10 ** DIGITS))}`;
  }
}
