import type { AuditService } from "../audit/audit.service.js";
import type { AuditAction } from "../contract.js";
import { networkOf } from "../shared/address.js";
import { describeBrowser } from "../shared/describe-browser.js";

/** What Better Auth was asked for, and what came out. */
export type AuthRequest = {
  path: string;
  headers: Headers | undefined;
  address: string;
  /** What was sent, already checked. */
  body: unknown;
  /** The status and code of an error, or null when it worked. */
  error: { status: number; code: string | undefined } | null;
  hasTwoFactor: boolean;
};

export const SIGN_IN = "/sign-in/username";

/** How someone signs in, by where the request goes. */
const WAYS: Readonly<Record<string, string>> = {
  [SIGN_IN]: "Password",
  "/two-factor/verify-totp": "Code",
  "/two-factor/verify-backup-code": "Backup code",
  "/passkey/verify-authentication": "Passkey",
};
const CHANGES: Readonly<Record<string, AuditAction>> = {
  "/change-password": "password.change",
  "/two-factor/disable": "two-factor.off",
  "/two-factor/generate-backup-codes": "two-factor.codes",
  "/passkey/verify-registration": "passkey.add",
};

/** Writes down who signs in, who fails to, and how that changes. */
export async function logAuthRequest(
  audit: AuditService,
  { path, headers, address, body, error, hasTwoFactor }: AuthRequest,
): Promise<void> {
  const from: string = networkOf(address) || "Unknown address";
  const browser: string = describeBrowser(headers?.get("user-agent"));
  const isSignedIn: boolean =
    headers?.get("cookie")?.includes("session_token=") ?? false;
  const way: string | undefined = WAYS[path];
  // The first code also goes there, to turn two-step sign-in on.
  const isSetup: boolean = path === "/two-factor/verify-totp" && isSignedIn;

  if (error) {
    const isWrongPassword: boolean = error.code === "INVALID_PASSWORD";
    if (way !== undefined && !isSetup && error.status === 401) {
      await audit.count(
        "visitor",
        "sign-in.failed",
        from,
        `${way}, ${browser}`,
      );
    } else if (isWrongPassword && isSignedIn) {
      await audit.count(
        "admin",
        "sign-in.failed",
        from,
        `Password for a change while signed in, ${browser}`,
      );
    }
    return;
  }
  if (isSetup) {
    await audit.record("admin", "two-factor.on", from, browser);
  } else if (path === SIGN_IN && hasTwoFactor) {
    await audit.record("visitor", "sign-in.password", from, browser);
  } else if (way !== undefined) {
    await audit.record("admin", "sign-in", from, `${way}, ${browser}`);
  } else {
    const change: AuditAction | undefined = CHANGES[path];
    if (change === undefined) return;
    const name: unknown =
      typeof body === "object" && body !== null && "name" in body
        ? body.name
        : undefined;
    await audit.record(
      "admin",
      change,
      from,
      typeof name === "string" ? `${name}, ${browser}` : browser,
    );
  }
}
