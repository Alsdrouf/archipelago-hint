import * as z from "zod";

/** What every list with pages takes. */
export const pageQuery = z.object({
  search: z.string().max(100).default(""),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
