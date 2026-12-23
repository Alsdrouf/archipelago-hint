import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { twoFactor, username } from "better-auth/plugins";
import type { Kysely } from "kysely";

import type { AuditService } from "../audit/audit.service.js";
import type { Config } from "../config.js";
import { APP_NAME, PASSWORD_MAX, PASSWORD_MIN } from "../contract.js";
import type { Database } from "../database/database.js";
import { isOwnOrigin } from "./origin.js";
import { RECENT_SECONDS } from "./recent.js";
import { CLIENT_ADDRESS_HEADER, requestRules } from "./request-rules.js";
import { SIGN_IN } from "./sign-in-log.js";

type AuthPaths = { get: string[]; post: string[] };

/**
 * The only parts of Better Auth that the browser may use. The API has its
 * own versions of the rest.
 */
export function authPaths({ hasPasskeys }: Config): AuthPaths {
  return {
    get: hasPasskeys
      ? [
          "/passkey/generate-register-options",
          "/passkey/generate-authenticate-options",
        ]
      : [],
    post: [
      SIGN_IN,
      "/sign-out",
      "/change-password",
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/generate-backup-codes",
      "/two-factor/verify-totp",
      "/two-factor/verify-backup-code",
      ...(hasPasskeys
        ? ["/passkey/verify-registration", "/passkey/verify-authentication"]
        : []),
    ],
  };
}

// The type depends on the plugins, so it has to come from the function itself.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/explicit-function-return-type
export function createAuth(
  config: Config,
  database: Kysely<Database>,
  audit: AuditService,
) {
  return betterAuth({
    appName: APP_NAME,
    baseURL: config.siteOrigin,
    basePath: "/api/auth",
    secret: config.authSecret,
    telemetry: { enabled: false },
    database: { db: database, type: "postgres", transaction: true },
    trustedOrigins: (request?: Request): string[] => {
      const origin: string | undefined =
        request?.headers.get("origin") ?? undefined;
      const host: string | undefined =
        request?.headers.get("x-forwarded-host") ??
        request?.headers.get("host") ??
        undefined;
      return origin !== undefined &&
        isOwnOrigin(origin, host, config.siteOrigin)
        ? [origin]
        : [];
    },
    session: { freshAge: RECENT_SECONDS },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    plugins: [
      username(),
      twoFactor({ issuer: APP_NAME }),
      passkey({
        rpID: new URL(config.siteOrigin).hostname,
        rpName: APP_NAME,
        origin: config.siteOrigin,
        // A passkey replaces the password and the code, so it has to ask for a
        // fingerprint, a face or a PIN, and know whose it is.
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      }),
    ],
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        [SIGN_IN]: { window: 60, max: 10 },
        "/change-password": { window: 60, max: 5 },
        "/two-factor/*": { window: 60, max: 10 },
        "/passkey/*": { window: 60, max: 30 },
      },
    },
    advanced: {
      cookiePrefix: "archipelago-hint",
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    hooks: requestRules(database, audit),
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** NestJS can't inject by type here, as it is not a class. */
export const AUTH = Symbol("AUTH");

/** Makes or updates the tables of Better Auth. */
export async function migrateAuth(auth: Auth): Promise<void> {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
}
