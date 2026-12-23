import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { admin, twoFactor, username } from "better-auth/plugins";
import type { Kysely } from "kysely";

import { writeAudit } from "../audit/audit.service.js";
import type { Config } from "../config.js";
import {
  APP_NAME,
  PASSWORD_MAX,
  PASSWORD_MIN,
  SIGN_IN_PROVIDERS,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
  type Role,
  type SignInProvider,
} from "../contract.js";
import type { Database } from "../database/database.js";
import { isOwnOrigin } from "./origin.js";
import { RECENT_SECONDS } from "./recent.js";
import {
  ACCOUNT_PAGE,
  LINK,
  requestRules,
  SIGN_IN,
  SIGN_IN_WITH,
  SIGN_UP,
} from "./request-rules.js";
import { findFreeUsername, UNKNOWN_NAME } from "./usernames.js";

type ProviderUser = { name: string; email: string };

type AuthPaths = { get: string[]; post: string[] };

/**
 * The only parts of Better Auth that the browser may use. The API has its own
 * versions of the rest, with its own rules.
 */
export function authPaths({ signIn }: Config): AuthPaths {
  const providers: SignInProvider[] = configuredProviders(signIn);
  return {
    get: [
      ...providers.map((provider): string => `/callback/${provider}`),
      ...(signIn.hasPasskeys
        ? [
            "/passkey/generate-register-options",
            "/passkey/generate-authenticate-options",
          ]
        : []),
    ],
    post: [
      SIGN_IN,
      SIGN_UP,
      "/sign-out",
      "/change-password",
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/generate-backup-codes",
      "/two-factor/verify-totp",
      "/two-factor/verify-backup-code",
      ...(providers.length > 0 ? [SIGN_IN_WITH, LINK] : []),
      ...(signIn.hasPasskeys
        ? ["/passkey/verify-registration", "/passkey/verify-authentication"]
        : []),
    ],
  };
}

export const configuredProviders = (
  signIn: Config["signIn"],
): SignInProvider[] =>
  SIGN_IN_PROVIDERS.filter(
    (provider: SignInProvider): boolean => signIn[provider] !== null,
  );

/** Set by the website from the connection, so that visitors can't choose it. */
const CLIENT_ADDRESS_HEADER = "x-client-address";

const DEFAULT_ROLE: Role = "user";

// The type depends on the plugins, so it has to come from the function itself.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/explicit-function-return-type
export function createAuth(config: Config, database: Kysely<Database>) {
  const { google, discord } = config.signIn;
  // Nothing here asks Google or Discord for anything later.
  const withoutTokens = {
    accessToken: null,
    refreshToken: null,
    idToken: null,
  };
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
    onAPIError: { errorURL: `${config.siteOrigin}${ACCOUNT_PAGE}` },
    session: { freshAge: RECENT_SECONDS },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    // Only who someone is: no email address, and no name from Google.
    socialProviders: {
      ...(google && {
        google: {
          ...google,
          disableDefaultScope: true,
          scope: ["openid"],
          includeGrantedScopes: false,
          prompt: "select_account" as const,
          mapProfileToUser: ({ sub }): ProviderUser => ({
            name: UNKNOWN_NAME,
            email: `${sub}@google.invalid`,
          }),
        },
      }),
      ...(discord && {
        discord: {
          ...discord,
          disableDefaultScope: true,
          scope: ["identify"],
          mapProfileToUser: ({ id, username: name }): ProviderUser => ({
            name,
            email: `${id}@discord.invalid`,
          }),
        },
      }),
    },
    account: {
      accountLinking: {
        // Only by someone who is signed in, never because something matches.
        disableImplicitLinking: true,
        trustedProviders: [...SIGN_IN_PROVIDERS],
        allowDifferentEmails: true,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (typeof user.username === "string") return undefined;
            // Someone new, from Google or Discord.
            const name: string = await findFreeUsername(database, user.name);
            return {
              data: {
                ...user,
                name,
                username: name.toLowerCase(),
                displayUsername: name,
                image: null,
              },
            };
          },
          after: async ({ name }): Promise<void> => {
            await writeAudit(database, {
              actor: name,
              action: "account.create",
              target: name,
              detail: null,
            });
          },
        },
      },
      account: {
        create: {
          before: (account) =>
            Promise.resolve({ data: { ...account, ...withoutTokens } }),
        },
        update: {
          before: (account) =>
            Promise.resolve({ data: { ...account, ...withoutTokens } }),
        },
      },
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameValidator: (name: string): boolean =>
          USERNAME_PATTERN.test(name),
      }),
      admin({
        defaultRole: DEFAULT_ROLE,
        bannedUserMessage: "An admin has blocked this account.",
      }),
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
        [SIGN_UP]: { window: 60 * 60, max: 5 },
        [SIGN_IN_WITH]: { window: 60, max: 20 },
        "/change-password": { window: 60, max: 5 },
        "/two-factor/*": { window: 60, max: 10 },
        "/passkey/*": { window: 60, max: 30 },
      },
    },
    advanced: {
      cookiePrefix: "archipelago-hint",
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    hooks: requestRules(config.siteOrigin),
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
