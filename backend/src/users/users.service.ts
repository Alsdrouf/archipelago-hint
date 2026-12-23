import { randomInt } from "node:crypto";

import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Kysely, SelectQueryBuilder } from "kysely";

import { AUTH, type Auth } from "../auth/auth.js";
import type {
  ManagedUser,
  ResetPasswordResponse,
  UserChange,
  UsersResponse,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";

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
  ) {}

  async list(search: string, page: number): Promise<UsersResponse> {
    // In a LIKE search, these would otherwise match anything.
    const pattern = `%${search.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
    const matching: SelectQueryBuilder<Database, "user", object> = this.database
      .selectFrom("user")
      .where("username", "like", pattern);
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
    adminId: string,
    userId: string,
    { role, blocked }: UserChange,
  ): Promise<void> {
    this.refuseOwn(adminId, userId);
    const result = await this.database
      .updateTable("user")
      .set({
        ...(role !== undefined && { role }),
        ...(blocked !== undefined && { banned: blocked }),
        updatedAt: new Date(),
      })
      .where("id", "=", userId)
      .executeTakeFirst();
    if (result.numUpdatedRows === 0n) throw this.notFound();
    if (blocked === true) await this.signOutEverywhere(userId);
  }

  async resetPassword(
    adminId: string,
    userId: string,
  ): Promise<ResetPasswordResponse> {
    this.refuseOwn(adminId, userId);
    const { internalAdapter, password: hasher } = await this.auth.$context;
    if (!(await internalAdapter.findUserById(userId))) throw this.notFound();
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
    return { password };
  }

  /** For someone who lost their phone and their backup codes. */
  async turnOffTwoFactor(adminId: string, userId: string): Promise<void> {
    this.refuseOwn(adminId, userId);
    await this.database.transaction().execute(async (transaction) => {
      const result = await transaction
        .updateTable("user")
        .set({ twoFactorEnabled: false, updatedAt: new Date() })
        .where("id", "=", userId)
        .executeTakeFirst();
      if (result.numUpdatedRows === 0n) throw this.notFound();
      await transaction
        .deleteFrom("twoFactor")
        .where("userId", "=", userId)
        .execute();
    });
  }

  async remove(adminId: string, userId: string): Promise<void> {
    this.refuseOwn(adminId, userId);
    const { internalAdapter } = await this.auth.$context;
    if (!(await internalAdapter.findUserById(userId))) throw this.notFound();
    await internalAdapter.deleteUser(userId);
  }

  /** This also means that there is always an admin left. */
  private refuseOwn(adminId: string, userId: string): void {
    if (adminId === userId) {
      throw new ForbiddenException("You can't do this to your own account.");
    }
  }

  private async signOutEverywhere(userId: string): Promise<void> {
    const { internalAdapter } = await this.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
  }

  private notFound(): NotFoundException {
    return new NotFoundException("This user no longer exists.");
  }
}
