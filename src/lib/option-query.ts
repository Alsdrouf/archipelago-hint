import type { GameOption, OptionGroup } from "@api/contract";

import {
  describeOption,
  isChanged,
  readPossibleValues,
} from "@/lib/describe-option";
import type { OptionValue } from "@/lib/game-yaml";
import {
  createQueryContext,
  type ParsedQuery,
  type QueryContext,
  type QueryField,
  type QueryOption,
  type QuerySubject,
  type QueryValue,
  type SearchedOption,
} from "@/lib/hint-query";

/**
 * The search of a game's options, for example:
 * category: Logic and (type: number or value: random)
 */

/** What is in the YAML, by the key of the option. */
export type OptionValues = Readonly<Record<string, unknown>>;

type OptionType = {
  value: string;
  description: string;
  types: readonly GameOption["type"][];
};

const TYPES: readonly OptionType[] = [
  { value: "on/off", description: "Yes or no", types: ["toggle"] },
  { value: "choice", description: "One of several", types: ["choice"] },
  { value: "number", description: "A number in a range", types: ["range"] },
  {
    value: "list",
    description: "Several things, with or without amounts",
    types: ["set", "counter"],
  },
  { value: "amounts", description: "A list with amounts", types: ["counter"] },
  { value: "text", description: "Any text", types: ["text"] },
  { value: "yaml", description: "Only in the YAML", types: ["other"] },
];

const includes = (text: string, part: string): boolean =>
  text.toLowerCase().includes(part.toLowerCase());
const equals = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

type OptionTest = (subject: QuerySubject) => boolean;

const onOption =
  (test: (searched: SearchedOption) => boolean): OptionTest =>
  ({ option }: QuerySubject): boolean =>
    option !== undefined && test(option);

function matchesText(option: GameOption, value: string, text: string): boolean {
  // So that "easy" doesn't find "very easy" too.
  if (option.type === "choice") {
    const exact = option.choices.find(
      (choice): boolean =>
        equals(choice.value, text) || equals(choice.label, text),
    );
    if (exact) return equals(exact.value, value);
  }
  return includes(value, text) || includes(describeOption(option, value), text);
}

function matchesValue(
  option: GameOption,
  value: OptionValue,
  text: string,
): boolean {
  if (typeof value === "boolean") {
    return (value ? ["true", "yes"] : ["false", "no"]).some(
      (word: string): boolean => word.startsWith(text.toLowerCase()),
    );
  }
  if (option.type === "range") {
    const isNumber: boolean = text.trim() !== "" && !Number.isNaN(Number(text));
    // So that 5 doesn't find 50 too.
    if (isNumber) return value === Number(text);
    // Some numbers have a name.
    return includes(describeOption(option, value), text);
  }
  if (typeof value === "object") {
    const entries: string[] = Array.isArray(value) ? value : Object.keys(value);
    return entries.length === 0
      ? equals(text, "none")
      : entries.some((entry: string): boolean => includes(entry, text));
  }
  return matchesText(option, String(value), text);
}

function hasValue({ option, raw }: SearchedOption, text: string): boolean {
  const values: OptionValue[] = readPossibleValues(option, raw);
  return values.length > 0
    ? values.some((value: OptionValue): boolean =>
        matchesValue(option, value, text),
      )
    : raw !== undefined && includes(describeOption(option, raw), text);
}

/** Those that options can have, and what is in the lists now. */
function listValues(
  options: readonly GameOption[],
  values: OptionValues,
): QueryOption[] {
  const found = new Map<string, QueryOption>();
  const add = (value: string, description?: string): void => {
    const key: string = value.toLowerCase();
    // A quote can't be written in a search.
    if (value === "" || value.includes('"') || found.has(key)) return;
    found.set(key, { value, ...(description && { description }) });
  };
  const has = (...types: GameOption["type"][]): boolean =>
    options.some(({ type }: GameOption): boolean => types.includes(type));
  if (has("toggle")) {
    add("true", "Yes");
    add("false", "No");
  }
  if (has("toggle", "choice", "range")) add("random", "Chosen by Archipelago");
  if (has("set", "counter")) add("none", "Empty lists");
  for (const option of options) {
    if (option.type === "choice") {
      for (const { value, label } of option.choices) {
        add(value, equals(value, label) ? undefined : label);
      }
    } else if (option.type === "set" || option.type === "counter") {
      for (const value of readPossibleValues(option, values[option.key])) {
        const entries: string[] = Array.isArray(value)
          ? value
          : Object.keys(value);
        for (const entry of entries) add(entry, option.name);
      }
    }
  }
  return [...found.values()];
}

export function createOptionContext(
  groups: readonly OptionGroup[],
  values: OptionValues,
): QueryContext {
  const options: GameOption[] = groups.flatMap(
    (group: OptionGroup): GameOption[] => group.options,
  );
  const fields: QueryField[] = [
    {
      name: "category",
      description: "The group that it is in",
      test: ({ text }: QueryValue): OptionTest => {
        const isExact: boolean = groups.some(({ name }: OptionGroup): boolean =>
          equals(name, text),
        );
        return onOption(({ category }: SearchedOption): boolean =>
          isExact ? equals(category, text) : includes(category, text),
        );
      },
      values: (): QueryOption[] =>
        groups.map(({ name }: OptionGroup): QueryOption => ({ value: name })),
    },
    {
      name: "type",
      description: "Number, list, on/off and so on",
      test: ({ text }: QueryValue): OptionTest | null => {
        const type: OptionType | undefined = TYPES.find(
          ({ value }: OptionType): boolean =>
            value.startsWith(text.toLowerCase()),
        );
        return type
          ? onOption(({ option }: SearchedOption): boolean =>
              type.types.includes(option.type),
            )
          : null;
      },
      values: (): QueryOption[] =>
        TYPES.filter(({ types }: OptionType): boolean =>
          options.some(({ type }: GameOption): boolean => types.includes(type)),
        ).map(({ value, description }: OptionType): QueryOption => ({
          value,
          description,
        })),
    },
    {
      name: "value",
      description: "What it is set to, or what is in the list",
      test: ({ text }: QueryValue): OptionTest =>
        onOption((searched: SearchedOption): boolean =>
          hasValue(searched, text),
        ),
      values: (): QueryOption[] => listValues(options, values),
    },
    {
      name: "isChanged",
      description: "Whether it differs from how it usually is",
      test: ({ text }: QueryValue): OptionTest | null => {
        const wanted: string | undefined = ["true", "false"].find(
          (value: string): boolean => value.startsWith(text.toLowerCase()),
        );
        return wanted === undefined
          ? null
          : onOption(
              ({ option, raw }: SearchedOption): boolean =>
                isChanged(option, raw) === (wanted === "true"),
            );
      },
      values: (): QueryOption[] => [
        { value: "true", description: "Changed" },
        { value: "false", description: "As usual" },
      ],
    },
  ];
  return createQueryContext(
    [],
    { slot: 0, name: "", alias: "" },
    {
      fields,
      texts: ({ option }: QuerySubject): (string | undefined)[] => [
        option?.option.name,
        option?.option.key,
      ],
    },
  );
}

/** The groups with only the options that match. Empty ones are left out. */
export function searchOptions(
  groups: readonly OptionGroup[],
  query: ParsedQuery,
  values: OptionValues,
  onlyChanged: boolean,
): OptionGroup[] {
  if (!query.ok) return [];
  return groups
    .map((group: OptionGroup): OptionGroup => ({
      ...group,
      options: group.options.filter((option: GameOption): boolean => {
        const raw: unknown = values[option.key];
        return (
          (!onlyChanged || isChanged(option, raw)) &&
          query.test({
            done: false,
            location: "",
            option: { option, category: group.name, raw },
          })
        );
      }),
    }))
    .filter(({ options }: OptionGroup): boolean => options.length > 0);
}
