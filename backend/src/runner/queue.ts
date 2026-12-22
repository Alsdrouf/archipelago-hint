export class QueueFullError extends Error {}

/** Runs a few things at the same time, and lets the others wait. */
export class Queue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly atOnce: number,
    private readonly maxWaiting: number,
  ) {}

  async run<T>(action: () => Promise<T>): Promise<T> {
    if (this.running >= this.atOnce) {
      if (this.waiting.length >= this.maxWaiting) throw new QueueFullError();
      // Whoever ends hands over its place.
      await new Promise<void>(
        (resolve): void => void this.waiting.push(resolve),
      );
    } else {
      this.running += 1;
    }
    try {
      return await action();
    } finally {
      const next: (() => void) | undefined = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
