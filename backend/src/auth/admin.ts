import { Logger } from "@nestjs/common";
import type { Kysely } from "kysely";

import type { Config } from "../config.js";
import type { Database } from "../database/database.js";
import type { Auth } from "./auth.js";

/** Better Auth needs these, but nobody sees them. The ending is reserved. */
const NAME = "admin";
const EMAIL = "admin@users.invalid";

/** Makes the only account, unless there is one already. */
export async function createAdmin(
  { adminPassword }: Config,
  database: Kysely<Database>,
  auth: Auth,
): Promise<void> {
  const logger: Logger = new Logger("Admin");
  const existing = await database
    .selectFrom("user")
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (existing) return;
  if (adminPassword === null) {
    logger.warn("There is no admin. Set ADMIN_PASSWORD.");
    return;
  }
  const { internalAdapter, password } = await auth.$context;
  const hash: string = await password.hash(adminPassword);
  const { id } = await internalAdapter.createUser(
    {
      name: NAME,
      email: EMAIL,
      username: NAME,
      displayUsername: NAME,
      emailVerified: false,
    },
    { method: "email-password" },
  );
  await internalAdapter.linkAccount({
    userId: id,
    providerId: "credential",
    accountId: id,
    password: hash,
  });
  logger.log("Made the admin. Sign in with ADMIN_PASSWORD.");
}
