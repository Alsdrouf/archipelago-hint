import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Kysely } from "kysely";

import type { SignInMethods } from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";

/** How the admin signs in, besides the password. */
@Injectable()
export class SignInMethodsService {
  constructor(@Inject(DATABASE) private readonly database: Kysely<Database>) {}

  async list(): Promise<SignInMethods> {
    const [passkeys, admin] = await Promise.all([
      this.database
        .selectFrom("passkey")
        .select(["id", "name", "createdAt"])
        .orderBy("createdAt")
        .execute(),
      this.database
        .selectFrom("user")
        .select("twoFactorEnabled")
        .executeTakeFirstOrThrow(),
    ]);
    return {
      hasTwoFactor: admin.twoFactorEnabled ?? false,
      passkeys: passkeys.map(({ id, name, createdAt }) => ({
        id,
        name: name ?? "Passkey",
        createdAt: createdAt?.toISOString() ?? null,
      })),
    };
  }

  async removePasskey(id: string): Promise<void> {
    const { numDeletedRows } = await this.database
      .deleteFrom("passkey")
      .where("id", "=", id)
      .executeTakeFirst();
    if (numDeletedRows === 0n) {
      throw new NotFoundException("This was already removed.");
    }
  }
}
