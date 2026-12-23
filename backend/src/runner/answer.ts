import { Logger, UnprocessableEntityException } from "@nestjs/common";
import * as z from "zod";

const refused = z.object({ problem: z.string() });
const logger: Logger = new Logger("Scripts");

/**
 * Reads the last line that a script printed, which is its answer or a problem. Without
 * one it was stopped, for using too much memory or time, and `stopped` is the problem.
 */
export function readAnswer<T>(
  output: string,
  schema: z.ZodType<T>,
  stopped: string,
): T {
  const line: string = output.trim().split("\n").at(-1) ?? "";
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    logger.error(`A script printed: ${output.slice(-500)}`);
    throw new UnprocessableEntityException(stopped);
  }
  const problem = refused.safeParse(value);
  if (problem.success) {
    throw new UnprocessableEntityException(problem.data.problem);
  }
  return schema.parse(value);
}
