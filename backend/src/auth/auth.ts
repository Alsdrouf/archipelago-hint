import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { admin, username } from "better-auth/plugins";
import type { Kysely } from "kysely";
import * as z from "zod";

import type { Config } from "../config.js";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  type Role,
} from "../contract.js";
import type { Database } from "../database/database.js";
import { isOwnOrigin } from "./origin.js";
import { SignInLimit } from "./sign-in-limit.js";

const SIGN_IN = "/sign-in/username";
const SIGN_UP = "/sign-up/email";
/**
 * The only parts of Better Auth that the browser may use. The API has its own
 * versions of the rest, with its own rules.
 */
export const AUTH_PATHS: readonly string[] = [
  SIGN_IN,
  SIGN_UP,
  "/sign-out",
  "/change-password",
];

/** Set by the website from the connection, so that visitors can't choose it. */
const CLIENT_ADDRESS_HEADER = "x-client-address";

const DEFAULT_ROLE: Role = "user";

/**
 * Better Auth needs an email address, but accounts here have none. This ending
 * is reserved and can never receive mail (RFC 2606).
 */
export const placeholderEmail = (name: string): string =>
  `${name.toLowerCase()}@users.invalid`;

const signUpBody = z.strictObject({
  username: z.string(),
  password: z.string(),
});
const signInBody = z.object({ username: z.string() });

// The type depends on the plugins, so it has to come from the function itself.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/explicit-function-return-type
export function createAuth(config: Config, database: Kysely<Database>) {
  const limit: SignInLimit = new SignInLimit();
  return betterAuth({
    appName: "Archipelago Hint",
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
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameValidator: (name: string): boolean => /^[\w.-]+$/.test(name),
      }),
      admin({
        defaultRole: DEFAULT_ROLE,
        bannedUserMessage: "An admin has blocked this account.",
      }),
    ],
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        [SIGN_IN]: { window: 60, max: 10 },
        [SIGN_UP]: { window: 60 * 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "archipelago-hint",
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    hooks: {
      // eslint-disable-next-line @typescript-eslint/require-await -- Better Auth expects a promise.
      before: createAuthMiddleware(async (context) => {
        if (context.path === SIGN_UP) {
          // Anything else is refused, such as an email address.
          const body = signUpBody.safeParse(context.body);
          if (!body.success) {
            throw new APIError("BAD_REQUEST", {
              message: "Enter a username and a password.",
            });
          }
          const { username: name, password } = body.data;
          return {
            context: {
              body: {
                username: name,
                name,
                email: placeholderEmail(name),
                password,
              },
            },
          };
        }
        if (context.path === SIGN_IN) {
          const body = signInBody.safeParse(context.body);
          if (
            body.success &&
            limit.isBlocked(body.data.username.toLowerCase())
          ) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message:
                "Too many wrong passwords for this account. Try again in 15 minutes.",
            });
          }
        }
        return undefined;
      }),
      // eslint-disable-next-line @typescript-eslint/require-await -- Better Auth expects a promise.
      after: createAuthMiddleware(async (context) => {
        if (context.path !== SIGN_IN) return;
        const body = signInBody.safeParse(context.body);
        if (!body.success) return;
        const name: string = body.data.username.toLowerCase();
        const { returned } = context.context;
        if (!isAPIError(returned)) limit.succeed(name);
        else if (returned.statusCode === 401) limit.fail(name);
      }),
    },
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
