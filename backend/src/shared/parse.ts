import { BadRequestException } from "@nestjs/common";
import * as z from "zod";

/** Checks what a request brings along. */
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException(z.prettifyError(result.error));
  }
  return result.data;
}
