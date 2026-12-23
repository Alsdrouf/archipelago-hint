import { networkOf } from "./address.js";

/** Keeps many addresses from filling the memory. */
const MAX_ADDRESSES = 10_000;

type Uses = { count: number; until: number };

/** Limits how often something can happen for each address, in some time. */
export class AddressLimit {
  private readonly uses: Map<string, Uses> = new Map<string, Uses>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  isReached(address: string, now: number = Date.now()): boolean {
    const found: Uses | undefined = this.uses.get(networkOf(address));
    return found !== undefined && found.until > now && found.count >= this.max;
  }

  count(address: string, now: number = Date.now()): void {
    const network: string = networkOf(address);
    const found: Uses | undefined = this.uses.get(network);
    if (found && found.until > now) {
      found.count += 1;
      return;
    }
    // Added again at the end, so that the first one is always the oldest.
    this.uses.delete(network);
    if (this.uses.size >= MAX_ADDRESSES) {
      const oldest: string | undefined = this.uses.keys().next().value;
      if (oldest !== undefined) this.uses.delete(oldest);
    }
    this.uses.set(network, { count: 1, until: now + this.windowMs });
  }

  forget(address: string): void {
    this.uses.delete(networkOf(address));
  }
}
