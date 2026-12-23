import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import * as z from "zod";

import {
  PASSKEY_NAME_MAX,
  PASSWORD_MAX,
  SIGN_IN_PROVIDERS,
} from "../contract.js";
import { isRecent, SIGN_IN_AGAIN } from "./recent.js";
import { SignInLimit } from "./sign-in-limit.js";

export const SIGN_IN = "/sign-in/username";
export const SIGN_UP = "/sign-up/email";
export const SIGN_IN_WITH = "/sign-in/social";
export const LINK = "/link-social";
/** The page about someone's own account. */
export const ACCOUNT_PAGE = "/account";

/**
 * Better Auth needs an email address, but accounts here have none. These endings
 * are reserved and can never receive mail (RFC 2606).
 */
const PLACEHOLDER_ENDING = "@users.invalid";
export const placeholderEmail = (name: string): string =>
  `${name.toLowerCase()}${PLACEHOLDER_ENDING}`;
export const isPlaceholderOfName = (email: string): boolean =>
  email.endsWith(PLACEHOLDER_ENDING);

const provider = z.enum(SIGN_IN_PROVIDERS);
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
  [SIGN_UP]: z.strictObject({ username: z.string(), password: z.string() }),
  [SIGN_IN]: z.strictObject({ username: z.string(), password }),
  [SIGN_IN_WITH]: z.strictObject({ provider, page: z.string().max(500) }),
  [LINK]: z.strictObject({ provider }),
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

/** Only pages of this website, as anyone can make a link with something else. */
function toOwnPage(page: string, siteOrigin: string): string {
  const url: URL | null = URL.canParse(page, siteOrigin)
    ? new URL(page, siteOrigin)
    : null;
  return url?.origin === siteOrigin ? url.pathname + url.search : "/";
}

/** This website's own rules, before and after Better Auth handles a request. */
// The types depend on Better Auth's functions, which don't export them.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/explicit-function-return-type
export function requestRules(siteOrigin: string) {
  const limit: SignInLimit = new SignInLimit();
  return {
    before: createAuthMiddleware(async (context) => {
      const schema: z.ZodType | undefined = BODIES[context.path];
      if (!schema) return undefined;
      if (!schema.safeParse(context.body).success) {
        throw new APIError("BAD_REQUEST", {
          message: "Something is missing or wrong in this request.",
        });
      }
      const sent = context.body as Record<string, string>;
      if (context.path === SIGN_UP) {
        const { username: name = "" } = sent;
        return { context: { body: { name, email: placeholderEmail(name) } } };
      }
      if (
        context.path === SIGN_IN &&
        limit.isBlocked((sent.username ?? "").toLowerCase())
      ) {
        throw new APIError("TOO_MANY_REQUESTS", {
          message:
            "Too many wrong passwords for this account. Try again in 15 minutes.",
        });
      }
      if (context.path === SIGN_IN_WITH) {
        const page: string = toOwnPage(sent.page ?? "/", siteOrigin);
        return {
          context: {
            body: {
              callbackURL: page,
              // Asks for a name, with a link to go on.
              newUserCallbackURL: `${ACCOUNT_PAGE}?new=1&next=${encodeURIComponent(page)}`,
              errorCallbackURL: ACCOUNT_PAGE,
              disableRedirect: true,
            },
          },
        };
      }
      if (context.path === LINK) {
        // It is a new way into the account, for good.
        const session = await getSessionFromCtx(context);
        if (session && !isRecent(session.session.createdAt)) {
          throw new APIError("FORBIDDEN", { message: SIGN_IN_AGAIN });
        }
        return {
          context: {
            body: {
              callbackURL: ACCOUNT_PAGE,
              errorCallbackURL: ACCOUNT_PAGE,
              disableRedirect: true,
            },
          },
        };
      }
      return undefined;
    }),
    // eslint-disable-next-line @typescript-eslint/require-await -- Better Auth expects a promise.
    after: createAuthMiddleware(async (context) => {
      const { returned } = context.context;
      if (context.path === SIGN_IN) {
        const { username = "" } = context.body as { username?: string };
        const name: string = username.toLowerCase();
        if (!isAPIError(returned)) limit.succeed(name);
        else if (returned.statusCode === 401) limit.fail(name);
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
