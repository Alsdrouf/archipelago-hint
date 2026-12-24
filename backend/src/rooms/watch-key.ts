import { createHash, randomBytes } from "node:crypto";

/** Same as in room/watching.py. */
const PREFIX = "watch:";

/**
 * A key to look at a room as a player sees it. The room's server only gets its hash, so
 * that nobody can use what is in its console.
 */
export function createWatchKey(): { key: string; hash: string } {
  const key = PREFIX + randomBytes(32).toString("base64url");
  const hash: string = createHash("sha256").update(key).digest("hex");
  return { key, hash };
}
