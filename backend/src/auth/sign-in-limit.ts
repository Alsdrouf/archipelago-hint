const MAX_FAILURES = 20;
const WINDOW_MS: number = 15 * 60 * 1000;
/** Keeps made-up names from filling the memory. */
const MAX_NAMES = 10_000;

type Failures = { count: number; until: number };

/**
 * Limits wrong passwords per account. The limit per address alone can be
 * avoided by someone with many addresses.
 */
export class SignInLimit {
  private readonly failures: Map<string, Failures> = new Map<
    string,
    Failures
  >();

  isBlocked(username: string, now: number = Date.now()): boolean {
    const found: Failures | undefined = this.failures.get(username);
    return (
      found !== undefined && found.until > now && found.count >= MAX_FAILURES
    );
  }

  fail(username: string, now: number = Date.now()): void {
    const found: Failures | undefined = this.failures.get(username);
    if (found && found.until > now) {
      found.count += 1;
      return;
    }
    // Added again at the end, so that the first one is always the oldest.
    this.failures.delete(username);
    if (this.failures.size >= MAX_NAMES) {
      const oldest: string | undefined = this.failures.keys().next().value;
      if (oldest !== undefined) this.failures.delete(oldest);
    }
    this.failures.set(username, { count: 1, until: now + WINDOW_MS });
  }

  succeed(username: string): void {
    this.failures.delete(username);
  }
}
