import { Logger } from "@nestjs/common";
import type { Kysely } from "kysely";

import type { Auth } from "../auth/auth.js";
import { placeholderEmail } from "../auth/request-rules.js";
import type { Config } from "../config.js";
import type { Database } from "../database/database.js";

/** Makes the admin account of the settings, unless there is an admin already. */
export async function createFirstAdmin(
  { firstAdmin }: Config,
  database: Kysely<Database>,
  auth: Auth,
): Promise<void> {
  const logger: Logger = new Logger("FirstAdmin");
  const existing = await database
    .selectFrom("user")
    .select("id")
    .where("role", "=", "admin")
    .limit(1)
    .executeTakeFirst();
  if (existing) return;
  if (!firstAdmin) {
    logger.warn("There is no admin. Set ADMIN_USERNAME and ADMIN_PASSWORD.");
    return;
  }

  const { username, password } = firstAdmin;
  const taken = await database
    .selectFrom("user")
    .select("id")
    .where("username", "=", username.toLowerCase())
    .executeTakeFirst();
  if (taken) {
    // Someone else may have signed up with it, so it doesn't get these rights.
    logger.error(
      `"${username}" already exists and is no admin. Set another ADMIN_USERNAME.`,
    );
    return;
  }
  await auth.api.createUser({
    body: {
      email: placeholderEmail(username),
      name: username,
      password,
      role: "admin",
      data: { username, displayUsername: username },
    },
  });
  logger.log(`Made the admin account "${username}".`);
}
