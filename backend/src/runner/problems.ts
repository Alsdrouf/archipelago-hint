import type { Problem } from "./protocol.js";

/** More than this at once is the same problem over and over. */
const MAX = 50;

/** What went wrong here, until the API writes it down for the admin. */
export class Problems {
  private list: Problem[] = [];

  add(source: string, problem: string): void {
    if (this.list.length < MAX) this.list.push({ source, problem });
  }

  /** Each is only given out once. */
  take(): Problem[] {
    const taken: Problem[] = this.list;
    this.list = [];
    return taken;
  }
}
