/** How long after signing in someone can add or remove ways to sign in. */
export const RECENT_SECONDS: number = 24 * 60 * 60;

export const SIGN_IN_AGAIN =
  "You signed in a while ago. To be sure that it's you, sign out and in again first.";

export const isRecent = (signedInAt: Date): boolean =>
  Date.now() - signedInAt.getTime() < RECENT_SECONDS * 1000;
