import { asArray, asString } from "@/lib/poptracker/json";
import { LEVEL, type JsonValue, type Level } from "@/lib/poptracker/types";

type Rule = { text: string; optional: boolean };

/** Rules that must all pass. */
type Term = { rules: Rule[]; inspectOnly: boolean };

/** Terms of which one must pass. Null means no rules: always reachable. */
export type Rules = Term[] | null;

/** How a pack's rules are checked against the tracker's state. */
export type RuleHost = {
  /** How many of an item code the player has. */
  count: (code: string) => number;
  /** Calls a pack's Lua function, for "$" rules. */
  call: (name: string, args: string[]) => number | boolean;
  /** The level of a location or section, for "@" rules. */
  levelOf: (path: string) => Level;
};

function toRule(text: string): Rule | null {
  const trimmed: string = text.trim();
  if (trimmed === "") return null;
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return { text: trimmed.slice(1, -1).trim(), optional: true };
  }
  return { text: trimmed, optional: false };
}

function toTerm(texts: string[]): Term | null {
  let inspectOnly: boolean = false;
  const parts: string[] = [...texts];
  const first: string = (parts[0] ?? "").trim();
  const last: string = (parts.at(-1) ?? "").trim();
  if (first.startsWith("{") && last.endsWith("}")) {
    // "{a, b}" can be reached for a look, but not collected.
    inspectOnly = true;
    parts[0] = first.slice(1);
    parts[parts.length - 1] = (parts.length === 1 ? parts[0] : last).slice(
      0,
      -1,
    );
  }
  const rules: Rule[] = parts
    .map(toRule)
    .filter((rule: Rule | null): rule is Rule => rule !== null);
  return rules.length === 0 && !inspectOnly ? null : { rules, inspectOnly };
}

/**
 * Reads access_rules or visibility_rules: a list of terms, each a string of
 * comma separated rules or a list of rules. A single string is one term.
 */
export function parseRules(value: JsonValue | undefined): Rules {
  if (value === undefined || value === null) return null;
  const terms: JsonValue[] = typeof value === "string" ? [[value]] : asArray(value);
  const parsed: Term[] = terms
    .map((term: JsonValue): Term | null =>
      Array.isArray(term)
        ? toTerm(term.map((rule: JsonValue): string => asString(rule)))
        : toTerm(asString(term).split(",")),
    )
    .filter((term: Term | null): term is Term => term !== null);
  return parsed.length === 0 ? null : parsed;
}

/** What can make rules give more than reachable or not. */
export type RulesUse = {
  optional: boolean;
  inspect: boolean;
  /** Takes a level from a Lua function, which can be any. */
  scripted: boolean;
};

export function rulesUse(rules: Rules): RulesUse {
  const terms: Term[] = rules ?? [];
  const all: Rule[] = terms.flatMap((term: Term): Rule[] => term.rules);
  return {
    optional: all.some((rule: Rule): boolean => rule.optional),
    inspect: terms.some((term: Term): boolean => term.inspectOnly),
    scripted: all.some((rule: Rule): boolean => rule.text.startsWith("^$")),
  };
}

/** Splits "name:3" into "name" and 3. */
function splitCount(text: string): [string, number | null] {
  const match: RegExpExecArray | null = /^(.*):(\d+)$/.exec(text);
  return match ? [match[1] ?? "", Number(match[2])] : [text, null];
}

function toLevel(value: number | boolean): Level {
  if (typeof value === "boolean") return value ? LEVEL.Normal : LEVEL.None;
  const known: Level[] = Object.values(LEVEL);
  // Picks the best known level that the number reaches.
  let best: Level = LEVEL.None;
  for (const level of known) if (value >= level) best = level;
  return best;
}

function ruleLevel(rule: Rule, host: RuleHost): Level {
  let text: string = rule.text;
  const isLevel: boolean = text.startsWith("^");
  if (isLevel) text = text.slice(1);

  let level: Level;
  if (text.startsWith("@")) {
    level = host.levelOf(splitCount(text.slice(1))[0]);
  } else if (text.startsWith("$")) {
    const [call, needed] = splitCount(text.slice(1));
    const [name = "", ...args] = call.split("|");
    const result: number | boolean = host.call(name, args);
    if (isLevel) level = toLevel(result);
    else if (typeof result === "boolean") {
      level = result ? LEVEL.Normal : LEVEL.None;
    } else level = result >= (needed ?? 1) ? LEVEL.Normal : LEVEL.None;
  } else {
    const [code, needed] = splitCount(text);
    level = host.count(code) >= (needed ?? 1) ? LEVEL.Normal : LEVEL.None;
  }
  // A missing optional rule only makes it a sequence break.
  return rule.optional ? (Math.max(level, LEVEL.SequenceBreak) as Level) : level;
}

/** The level that a set of rules gives, before any parent's rules. */
export function rulesLevel(rules: Rules, host: RuleHost): Level {
  if (rules === null) return LEVEL.Normal;
  let best: Level = LEVEL.None;
  for (const term of rules) {
    let level: Level = LEVEL.Normal;
    for (const rule of term.rules) {
      level = Math.min(level, ruleLevel(rule, host)) as Level;
      if (level === LEVEL.None) break;
    }
    if (term.inspectOnly) {
      if (level >= LEVEL.SequenceBreak) best = Math.max(best, LEVEL.Inspect) as Level;
    } else best = Math.max(best, level) as Level;
  }
  return best;
}
