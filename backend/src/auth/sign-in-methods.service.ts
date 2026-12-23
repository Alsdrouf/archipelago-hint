import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Kysely, Transaction } from "kysely";
import { DatabaseError } from "pg";

import {
  SIGN_IN_PROVIDERS,
  type SignInMethods,
  type SignInProvider,
} from "../contract.js";
import { DATABASE, type Database } from "../database/database.js";
import { newId } from "../shared/id.js";
import { AUTH, type Auth } from "./auth.js";
import { isPlaceholderOfName, placeholderEmail } from "./request-rules.js";

const PASSWORD = "credential";
const UNIQUE_VIOLATION = "23505";

/** The ways into someone's own account, and its name. */
@Injectable()
export class SignInMethodsService {
  constructor(
    @Inject(DATABASE) private readonly database: Kysely<Database>,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  async list(
    userId: string,
    database: Kysely<Database> = this.database,
  ): Promise<SignInMethods> {
    const accounts = await database
      .selectFrom("account")
      .select("providerId")
      .where("userId", "=", userId)
      .execute();
    const passkeys = await database
      .selectFrom("passkey")
      .select(["id", "name", "createdAt"])
      .where("userId", "=", userId)
      .orderBy("createdAt")
      .execute();
    const user = await database
      .selectFrom("user")
      .select("twoFactorEnabled")
      .where("id", "=", userId)
      .executeTakeFirst();
    const used: string[] = accounts.map(({ providerId }): string => providerId);
    return {
      hasPassword: used.includes(PASSWORD),
      hasTwoFactor: user?.twoFactorEnabled ?? false,
      providers: SIGN_IN_PROVIDERS.filter((provider: SignInProvider): boolean =>
        used.includes(provider),
      ),
      passkeys: passkeys.map(({ id, name, createdAt }) => ({
        id,
        name: name ?? "Passkey",
        createdAt: createdAt?.toISOString() ?? null,
      })),
    };
  }

  /** For people who came from Google or Discord. Changing one is another matter. */
  async setFirstPassword(userId: string, password: string): Promise<void> {
    const { password: hasher } = await this.auth.$context;
    const hash: string = await hasher.hash(password);
    await this.whileLocked(userId, async (transaction): Promise<void> => {
      if ((await this.list(userId, transaction)).hasPassword) {
        throw new ConflictException("Your account already has a password.");
      }
      const now: Date = new Date();
      await transaction
        .insertInto("account")
        .values({
          id: newId(),
          accountId: userId,
          providerId: PASSWORD,
          userId,
          password: hash,
          createdAt: now,
          updatedAt: now,
        })
        .execute();
    });
  }

  removeProvider(userId: string, provider: SignInProvider): Promise<void> {
    return this.removeOne(userId, async (transaction): Promise<bigint> => {
      const { numDeletedRows } = await transaction
        .deleteFrom("account")
        .where("userId", "=", userId)
        .where("providerId", "=", provider)
        .executeTakeFirst();
      return numDeletedRows;
    });
  }

  removePasskey(userId: string, id: string): Promise<void> {
    return this.removeOne(userId, async (transaction): Promise<bigint> => {
      const { numDeletedRows } = await transaction
        .deleteFrom("passkey")
        .where("userId", "=", userId)
        .where("id", "=", id)
        .executeTakeFirst();
      return numDeletedRows;
    });
  }

  /** Never the last one, as nobody could sign in anymore. */
  private removeOne(
    userId: string,
    remove: (transaction: Transaction<Database>) => Promise<bigint>,
  ): Promise<void> {
    return this.whileLocked(userId, async (transaction): Promise<void> => {
      if ((await remove(transaction)) === 0n) {
        throw new NotFoundException("This was already removed.");
      }
      const left: SignInMethods = await this.list(userId, transaction);
      if (
        !left.hasPassword &&
        left.providers.length === 0 &&
        left.passkeys.length === 0
      ) {
        throw new ConflictException(
          "This is the only way into your account. Set a password first.",
        );
      }
    });
  }

  /** One change at a time for each account. Undoes everything when it throws. */
  private whileLocked(
    userId: string,
    action: (transaction: Transaction<Database>) => Promise<void>,
  ): Promise<void> {
    return this.database.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom("user")
        .select("id")
        .where("id", "=", userId)
        .forUpdate()
        .execute();
      await action(transaction);
    });
  }

  async rename(userId: string, username: string): Promise<void> {
    const { email } = await this.database
      .selectFrom("user")
      .select("email")
      .where("id", "=", userId)
      .executeTakeFirstOrThrow();
    try {
      await this.database
        .updateTable("user")
        .set({
          name: username,
          username: username.toLowerCase(),
          displayUsername: username,
          // Otherwise nobody could sign up with the old name.
          ...(isPlaceholderOfName(email) && {
            email: placeholderEmail(username),
          }),
          updatedAt: new Date(),
        })
        .where("id", "=", userId)
        .execute();
    } catch (error: unknown) {
      if (error instanceof DatabaseError && error.code === UNIQUE_VIOLATION) {
        throw new ConflictException("Someone else already has this username.");
      }
      throw error;
    }
  }
}
