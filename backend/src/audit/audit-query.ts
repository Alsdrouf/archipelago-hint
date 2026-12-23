import { sql, type Expression, type SqlBool } from "kysely";
import * as z from "zod";

import {
  AUDIT_ACTORS,
  AUDIT_KINDS,
  AUDIT_QUERY_MAX,
  type AuditAction,
  type AuditActor,
  type AuditQuery,
} from "../contract.js";
import { containing } from "../shared/like.js";

const ACTIONS: AuditAction[] = Object.values(AUDIT_KINDS).flat();

const parts: z.ZodType<AuditQuery[]> = z.lazy(() => z.array(auditQuery));
const auditQuery: z.ZodType<AuditQuery> = z.union([
  z.strictObject({ all: parts }),
  z.strictObject({ some: parts }),
  z.strictObject({ not: z.lazy(() => auditQuery) }),
  z.strictObject({ actions: z.array(z.enum(ACTIONS)) }),
  z.strictObject({ who: z.string() }),
  z.strictObject({ name: z.string() }),
  z.strictObject({ detail: z.string() }),
  z.strictObject({ text: z.string() }),
]);

/** In an address, as JSON. */
export const auditQueryParam: z.ZodType<AuditQuery, string | undefined> = z
  .string()
  .max(AUDIT_QUERY_MAX)
  .default('{"all":[]}')
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue("This isn't JSON.");
      return z.NEVER;
    }
  })
  .pipe(auditQuery);

type Condition = Expression<SqlBool>;

const isActor = (who: string): who is AuditActor =>
  (AUDIT_ACTORS as readonly string[]).includes(who);

function join(conditions: Condition[], word: "and" | "or"): Condition {
  // Without any, "all" matches everything and "some" matches nothing.
  if (conditions.length === 0) return sql`${sql.lit(word === "and")}`;
  return sql`(${sql.join(conditions, word === "and" ? sql` and ` : sql` or `)})`;
}

/** Never null, so that "not" works for all of them. */
export function toCondition(query: AuditQuery): Condition {
  if ("all" in query) return join(query.all.map(toCondition), "and");
  if ("some" in query) return join(query.some.map(toCondition), "or");
  if ("not" in query) return sql`(not ${toCondition(query.not)})`;
  if ("actions" in query) {
    return join(
      query.actions.map((action) => sql`action = ${action}`),
      "or",
    );
  }
  if ("name" in query) return sql`(target ilike ${containing(query.name)})`;
  if ("detail" in query) {
    return sql`(coalesce(detail, '') ilike ${containing(query.detail)})`;
  }
  if ("text" in query) {
    const pattern: string = containing(query.text);
    return sql`(concat_ws(chr(10), actor, target, detail) ilike ${pattern})`;
  }
  const who: string = query.who.toLowerCase();
  if (who === "any") return join([], "and");
  if (isActor(who)) return sql`(actor = ${who})`;
  return sql`(actor = 'player' and action like 'player.%' and target ilike ${containing(who)})`;
}
