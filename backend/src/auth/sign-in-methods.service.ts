import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Kysely } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import type { SignInMethods } from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";

/** How the admin signs in, besides the password. */
@Injectable()
export class SignInMethodsService {
  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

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
    const removed = await this.database
      .deleteFrom("passkey")
      .where("id", "=", id)
      .returning("name")
      .executeTakeFirst();
    if (!removed) {
      throw new NotFoundException("This was already removed.");
    }
    await this.audit.record(
      "admin",
      "passkey.remove",
      removed.name ?? "Passkey",
    );
  }
}
