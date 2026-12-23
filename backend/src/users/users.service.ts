import { randomInt } from "node:crypto";

import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Kysely, SelectQueryBuilder } from "kysely";

import { AuditService } from "../audit/audit.service.js";
import { AUTH, type Auth } from "../auth/auth.js";
import type {
  Account,
  ManagedUser,
  ResetPasswordResponse,
  Role,
  UserChange,
  UsersResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { containing } from "../shared/like.js";

const PAGE_SIZE = 25;
/** Without characters that look alike, as an admin may read it out. */
const PASSWORD_CHARACTERS =
  "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const NEW_PASSWORD_LENGTH = 16;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(search: string, page: number): Promise<UsersResponse> {
    const matching: SelectQueryBuilder<Database, "user", object> = this.database
      .selectFrom("user")
      .where("username", "like", containing(search.toLowerCase()));
    const [users, { total }] = await Promise.all([
      matching
        .select([
          "id",
          "displayUsername",
          "role",
          "banned",
          "twoFactorEnabled",
          "createdAt",
        ])
        .orderBy("username")
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
        .execute(),
      matching
        .select((expression) => expression.fn.countAll<string>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    return {
      users: users.map(
        ({
          id,
          displayUsername,
          role,
          banned,
          twoFactorEnabled,
          createdAt,
        }): ManagedUser => ({
          id,
          username: displayUsername,
          role,
          blocked: banned ?? false,
          hasTwoFactor: twoFactorEnabled ?? false,
          createdAt: createdAt.toISOString(),
        }),
      ),
      total: Number(total),
      pageSize: PAGE_SIZE,
    };
  }

  async change(
    admin: Account,
    userId: string,
    { role, blocked }: UserChange,
  ): Promise<void> {
    this.refuseOwn(admin, userId);
    const user = await this.find(userId);
    await this.database
      .updateTable("user")
      .set({
        ...(role !== undefined && { role }),
        ...(blocked !== undefined && { banned: blocked }),
        updatedAt: new Date(),
      })
      .where("id", "=", userId)
      .execute();
    if (blocked === true) await this.signOutEverywhere(userId);
    if (role !== undefined && role !== user.role) {
      await this.audit.record(
        admin,
        "account.role",
        user.displayUsername,
        `${user.role} → ${role}`,
      );
    }
    if (blocked !== undefined && blocked !== (user.banned ?? false)) {
      await this.audit.record(
        admin,
        blocked ? "account.block" : "account.unblock",
        user.displayUsername,
      );
    }
  }

  async resetPassword(
    admin: Account,
    userId: string,
  ): Promise<ResetPasswordResponse> {
    this.refuseOwn(admin, userId);
    const { internalAdapter, password: hasher } = await this.auth.$context;
    const { displayUsername } = await this.find(userId);
    const password: string = Array.from(
      { length: NEW_PASSWORD_LENGTH },
      (): string =>
        PASSWORD_CHARACTERS.charAt(randomInt(PASSWORD_CHARACTERS.length)),
    ).join("");
    const hash: string = await hasher.hash(password);
    if (await internalAdapter.findCredentialAccount(userId)) {
      await internalAdapter.updatePassword(userId, hash);
    } else {
      // They came from Google or Discord, and may not get in there anymore.
      await internalAdapter.linkAccount({
        userId,
        providerId: "credential",
        accountId: userId,
        password: hash,
      });
    }
    await this.signOutEverywhere(userId);
    await this.audit.record(admin, "account.reset-password", displayUsername);
    return { password };
  }

  /** For someone who lost their phone and their backup codes. */
  async turnOffTwoFactor(admin: Account, userId: string): Promise<void> {
    this.refuseOwn(admin, userId);
    const { displayUsername } = await this.find(userId);
    await this.database.transaction().execute(async (transaction) => {
      await transaction
        .updateTable("user")
        .set({ twoFactorEnabled: false, updatedAt: new Date() })
        .where("id", "=", userId)
        .execute();
      await transaction
        .deleteFrom("twoFactor")
        .where("userId", "=", userId)
        .execute();
    });
    await this.audit.record(admin, "account.two-factor-off", displayUsername);
  }

  async remove(admin: Account, userId: string): Promise<void> {
    this.refuseOwn(admin, userId);
    const { internalAdapter } = await this.auth.$context;
    const { displayUsername } = await this.find(userId);
    await internalAdapter.deleteUser(userId);
    await this.audit.record(admin, "account.delete", displayUsername);
  }

  /** This also means that there is always an admin left. */
  private refuseOwn(admin: Account, userId: string): void {
    if (admin.id === userId) {
      throw new ForbiddenException("You can't do this to your own account.");
    }
  }

  private async signOutEverywhere(userId: string): Promise<void> {
    const { internalAdapter } = await this.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
  }

  private async find(
    userId: string,
  ): Promise<{ displayUsername: string; role: Role; banned: boolean | null }> {
    const user = await this.database
      .selectFrom("user")
      .select(["displayUsername", "role", "banned"])
      .where("id", "=", userId)
      .executeTakeFirst();
    if (!user) throw new NotFoundException("This user no longer exists.");
    return user;
  }
}
