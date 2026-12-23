import { ConsoleLogger } from "@nestjs/common";

/** The part of the app that it comes from, and what went wrong. */
export type Report = (source: string, problem: string) => void;

const PROBLEM_MAX = 500;

function describe(message: unknown): string {
  if (!(message instanceof Error)) return String(message);
  // Where it happened, as the message alone often doesn't say.
  const place: string | undefined = message.stack
    ?.split("\n")
    .find((line: string): boolean => /^\s+at /.test(line))
    ?.trim();
  return place === undefined
    ? String(message)
    : `${String(message)} (${place})`;
}

/** Also passes on every error, so that the admin sees them without a terminal. */
export class ReportingLogger extends ConsoleLogger {
  constructor(private readonly report: Report) {
    super();
  }

  override error(message: unknown, ...others: unknown[]): void {
    super.error(message, ...others);
    // NestJS adds the name of the logger at the end.
    const source: unknown = others.at(-1);
    this.report(
      typeof source === "string" ? source : "Website",
      describe(message).slice(0, PROBLEM_MAX),
    );
  }
}
