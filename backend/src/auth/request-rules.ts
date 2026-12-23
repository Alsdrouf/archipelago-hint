import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import type { Kysely } from "kysely";
import * as z from "zod";

import { PASSKEY_NAME_MAX, PASSWORD_MAX } from "../contract.js";
import type { Database } from "../database/database.js";
import type { AuditService } from "../audit/audit.service.js";
import { networkOf } from "../shared/address.js";
import { AddressLimit } from "../shared/address-limit.js";
import { SIGN_IN_AGAIN } from "./recent.js";
import { logAuthRequest, SIGN_IN } from "./sign-in-log.js";

/** Set by the website from the connection, so that visitors can't choose it. */
export const CLIENT_ADDRESS_HEADER = "x-client-address";

const password = z.string().max(PASSWORD_MAX);
const code = z.strictObject({
  code: z.string().max(50),
  trustDevice: z.boolean().optional(),
});
const anything = z.record(z.string(), z.unknown());

/**
 * What the website sends. Better Auth takes more than this, such as an email
 * address or other pages to go to, so anything else is refused.
 */
const BODIES: Readonly<Record<string, z.ZodType>> = {
  [SIGN_IN]: z.strictObject({ password }),
  "/change-password": z.strictObject({
    currentPassword: password,
    newPassword: password,
    // Someone who knew the old one must not stay signed in.
    revokeOtherSessions: z.literal(true),
  }),
  "/two-factor/enable": z.strictObject({ password }),
  "/two-factor/disable": z.strictObject({ password }),
  "/two-factor/generate-backup-codes": z.strictObject({ password }),
  "/two-factor/verify-totp": code,
  "/two-factor/verify-backup-code": code,
  "/passkey/verify-registration": z.strictObject({
    response: anything,
    name: z.string().trim().min(1).max(PASSKEY_NAME_MAX),
  }),
  "/passkey/verify-authentication": z.strictObject({ response: anything }),
};

/** Better Auth's own words are for programmers. */
const MESSAGES: Readonly<Record<string, string>> = {
  SESSION_NOT_FRESH: SIGN_IN_AGAIN,
  INVALID_PASSWORD: "This password is wrong.",
  INVALID_USERNAME_OR_PASSWORD: "This password is wrong.",
  INVALID_CODE: "This code is wrong. Codes change every 30 seconds.",
  INVALID_BACKUP_CODE: "This backup code is wrong, or was used before.",
  INVALID_TWO_FACTOR_COOKIE: "This took too long. Enter your password again.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "Too many wrong codes. Enter your password again.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Try again in 15 minutes.",
  PASSKEY_NOT_FOUND:
    "This website doesn't know this passkey. It may have been removed.",
  AUTHENTICATION_FAILED: "This passkey couldn't be checked. Try again.",
  CHALLENGE_NOT_FOUND: "This took too long. Try again.",
  FAILED_TO_VERIFY_REGISTRATION: "This passkey couldn't be added. Try again.",
};

const MAX_WRONG_PASSWORDS = 20;
const WRONG_PASSWORDS_MS: number = 15 * 60 * 1000;

const addressOf = (headers: Headers | undefined): string =>
  headers?.get(CLIENT_ADDRESS_HEADER) ?? "";

/** This website's own rules, before and after Better Auth handles a request. */
// The types depend on Better Auth's functions, which don't export them.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/explicit-function-return-type
export function requestRules(database: Kysely<Database>, audit: AuditService) {
  // By address, as otherwise anyone could keep the admin out.
  const limit: AddressLimit = new AddressLimit(
    MAX_WRONG_PASSWORDS,
    WRONG_PASSWORDS_MS,
  );
  return {
    before: createAuthMiddleware(async (context) => {
      const schema: z.ZodType | undefined = BODIES[context.path];
      if (!schema) return undefined;
      if (!schema.safeParse(context.body).success) {
        throw new APIError("BAD_REQUEST", {
          message: "Something is missing or wrong in this request.",
        });
      }
      if (context.path !== SIGN_IN) return undefined;
      const address: string = addressOf(context.headers);
      if (limit.isReached(address)) {
        await audit.count("visitor", "sign-in.blocked", networkOf(address));
        throw new APIError("TOO_MANY_REQUESTS", {
          message: "Too many wrong passwords. Try again in 15 minutes.",
        });
      }
      const admin = await database
        .selectFrom("user")
        .select("username")
        .executeTakeFirst();
      if (!admin) {
        throw new APIError("CONFLICT", {
          message: "There is no admin yet. Set ADMIN_PASSWORD and restart.",
        });
      }
      return { context: { body: { username: admin.username } } };
    }),
    after: createAuthMiddleware(async (context) => {
      const { returned, newSession } = context.context;
      await logAuthRequest(audit, {
        path: context.path,
        headers: context.headers,
        address: addressOf(context.headers),
        body: context.body as unknown,
        error: isAPIError(returned)
          ? { status: returned.statusCode, code: returned.body?.code }
          : null,
        hasTwoFactor: newSession?.user["twoFactorEnabled"] === true,
      });
      if (context.path === SIGN_IN) {
        const address: string = addressOf(context.headers);
        if (!isAPIError(returned)) limit.forget(address);
        else if (returned.statusCode === 401) limit.count(address);
      }
      if (isAPIError(returned)) {
        const message: string | undefined = MESSAGES[returned.body?.code ?? ""];
        if (message !== undefined) {
          throw new APIError(returned.status, { message });
        }
      }
    }),
  };
}
