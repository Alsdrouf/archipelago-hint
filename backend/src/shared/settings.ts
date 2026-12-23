import * as z from "zod";

/** Docker Compose passes settings that are not set as empty text. */
export const optional = <T extends z.ZodType>(
  schema: T,
): z.ZodPreprocess<z.ZodOptional<T>> =>
  z.preprocess(
    (value: unknown): unknown => (value === "" ? undefined : value),
    z.optional(schema),
  );

export const secret: z.ZodString = z
  .string()
  .min(32, "must have at least 32 characters");

export const port: z.ZodType<number> = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535);

/** Only names the settings that are wrong, as their values can be secret. */
export function readSettings<T>(
  schema: z.ZodType<T>,
  env: NodeJS.ProcessEnv,
): T {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const problems: string = result.error.issues
    .map((issue): string => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Some settings are missing or wrong.\n${problems}`);
}
