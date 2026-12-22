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

export type PortRange = { first: number; last: number };

export const portRange: z.ZodType<PortRange> = z
  .string()
  .regex(/^\d+-\d+$/, "must look like 28000-28049")
  .transform((value: string): PortRange => {
    const [first = 0, last = 0]: number[] = value.split("-").map(Number);
    return { first, last };
  })
  .refine(
    ({ first, last }: PortRange): boolean =>
      first >= 1 && last <= 65535 && first <= last,
    "must go from a lower to a higher port",
  );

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
