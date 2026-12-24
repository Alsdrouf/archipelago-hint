import type { GameOption } from "@api/contract";

import { readOption, type OptionValue } from "@/lib/game-yaml";

/** What Archipelago can choose by itself. */
export const RANDOM_LABELS: Readonly<Record<string, string>> = {
  random: "Random",
  "random-low": "Random, mostly low",
  "random-high": "Random, mostly high",
};

/** Such as random-range-1-5 and random-range-low-1-5. */
const RANDOM_RANGE: RegExp =
  /^random-range-(?:(low|middle|high)-)?(-?\d+)-(-?\d+)$/;

/** The name of a number, as in "normal (100)". */
export const labelNumber = (name: string, number: number): string =>
  `${name.replaceAll("_", " ")} (${String(number)})`;

function describeText(option: GameOption, text: string): string {
  const random: string | undefined = RANDOM_LABELS[text];
  if (random !== undefined) return random;
  const [, mostly, from, to] = RANDOM_RANGE.exec(text) ?? [];
  if (from !== undefined && to !== undefined) {
    const range = `Random from ${from} to ${to}`;
    return mostly === undefined ? range : `${range}, mostly ${mostly}`;
  }
  if (option.type === "choice") {
    const known = option.choices.find(
      ({ value }): boolean => value.toLowerCase() === text.toLowerCase(),
    );
    if (known) return known.label;
  }
  if (option.type === "range") {
    const known = option.names.find(({ name }): boolean => name === text);
    if (known) return labelNumber(known.name, known.number);
  }
  return text === "" ? "Empty" : text;
}

function describeValue(option: GameOption, value: OptionValue): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return describeText(option, value);
  if (typeof value === "number") {
    const known =
      option.type === "range"
        ? option.names.find(({ number }): boolean => number === value)
        : undefined;
    return known ? labelNumber(known.name, value) : String(value);
  }
  const parts: string[] = Array.isArray(value)
    ? value
    : Object.entries(value).map(
        ([key, count]: [string, number]): string => `${key} ×${String(count)}`,
      );
  return parts.length === 0 ? "None" : parts.join(", ");
}

/** Several values, of which Archipelago picks one by their weights. */
function readWeights(raw: unknown): [string, number][] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
  return Object.entries(raw).filter(
    (entry: [string, unknown]): entry is [string, number] =>
      typeof entry[1] === "number" && entry[1] > 0,
  );
}

/** What an option can become. Empty when only the YAML can tell. */
export function readPossibleValues(
  option: GameOption,
  raw: unknown,
): OptionValue[] {
  if (option.type === "other") return [];
  const value: OptionValue | null = readOption(option, raw);
  if (value !== null) return [value];
  return readWeights(raw).flatMap(([key]: [string, number]): OptionValue[] => {
    const one: OptionValue | null = readOption(option, key);
    return one === null ? [] : [one];
  });
}

/** Null when it is something else than several values. */
function describeWeights(option: GameOption, raw: unknown): string | null {
  const weights: [string, number][] = readWeights(raw);
  if (weights.length < 2) return null;
  const total: number = weights.reduce(
    (sum: number, [, weight]: [string, number]): number => sum + weight,
    0,
  );
  const parts: string[] = weights.map(
    ([key, weight]: [string, number]): string => {
      const value: OptionValue | null = readOption(option, key);
      const text: string = value === null ? key : describeValue(option, value);
      return `${text} (${String(Math.round((weight / total) * 100))}%)`;
    },
  );
  return `One of: ${parts.join(", ")}`;
}

/** What an option is set to, in words. Undefined is how it usually is. */
export function describeOption(option: GameOption, raw: unknown): string {
  if (option.type === "other") {
    return raw === undefined ? "As usual" : JSON.stringify(raw);
  }
  const value: OptionValue | null = readOption(option, raw);
  if (value !== null) return describeValue(option, value);
  return describeWeights(option, raw) ?? JSON.stringify(raw);
}

/** Many files have every option, also those that are as usual. */
export const isChanged = (option: GameOption, raw: unknown): boolean =>
  describeOption(option, raw) !== describeOption(option, undefined);
