import type { GameChoice, GameOption } from "@api/contract";
import {
  Document,
  isMap,
  parseAllDocuments,
  type DocumentOptions,
  type ScalarTag,
  type SchemaOptions,
  type YAMLMap,
} from "yaml";

/** What Archipelago keeps of a name. */
export const PLAYER_NAME_MAX = 16;

/** Archipelago reads 9.0e-07 as a number, but 9e-7 as text. So they stay as they are. */
const keepSource = (tag: ScalarTag): ScalarTag => ({
  ...tag,
  stringify: (item, context, onComment, onChompKeep): string =>
    item.source ??
    tag.stringify?.(item, context, onComment, onChompKeep) ??
    String(item.value),
});

/** As Archipelago reads it. In this version, words such as "on" need quotes. */
const VERSION: DocumentOptions & SchemaOptions = {
  version: "1.1",
  customTags: (tags) =>
    tags.map((tag) =>
      typeof tag === "object" && "format" in tag && tag.format === "EXP"
        ? keepSource(tag as ScalarTag)
        : tag,
    ),
};

export type OptionValue =
  boolean | number | string | string[] | Record<string, number>;

/** The settings of one game, as far as a form can show them. */
export type GameSettings = {
  name: string;
  game: string;
  /** Only the options that are in the file. */
  values: Readonly<Record<string, unknown>>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const write = (document: Document): string =>
  document.toString({ lineWidth: 0 });

/** The start of the settings for a game, where every option is as usual. */
export function newGameYaml(game: string, name: string): string {
  return write(
    new Document(
      { name: name.slice(0, PLAYER_NAME_MAX), game, [game]: {} },
      VERSION,
    ),
  );
}

function parseOne(yaml: string): Document | null {
  const documents = parseAllDocuments(yaml, VERSION);
  // An empty text has no documents, but something else than a list.
  if (!Array.isArray(documents) || documents.length !== 1) return null;
  const [document] = documents;
  return document && document.errors.length === 0 && isMap(document.contents)
    ? document
    : null;
}

/** Null when a form can't show it, such as for several games in one file. */
export function readGameYaml(yaml: string): GameSettings | null {
  const document: Document | null = parseOne(yaml);
  if (!document) return null;
  const content: unknown = readContent(document);
  if (!isRecord(content)) return null;
  const { name, game } = content;
  if (typeof game !== "string") return null;
  const values: unknown = content[game] ?? {};
  if (!isRecord(values)) return null;
  return {
    name:
      typeof name === "string" || typeof name === "number" ? String(name) : "",
    game,
    values,
  };
}

function readContent(document: Document): unknown {
  try {
    return document.toJS();
  } catch {
    // Such as an alias of something that doesn't exist.
    return null;
  }
}

/** The games of a file, which can have several parts, and several games in each. */
function readGames(yaml: string): string[] {
  const documents = parseAllDocuments(yaml, VERSION);
  if (!Array.isArray(documents)) return [];
  const names: string[] = documents.flatMap((document): string[] => {
    const content: unknown =
      document.errors.length === 0 ? readContent(document) : null;
    if (!isRecord(content)) return [];
    const { game } = content;
    if (typeof game === "string") return [game];
    // One of them is drawn, by these weights.
    return isRecord(game)
      ? Object.keys(game).filter((name: string): boolean => Boolean(game[name]))
      : [];
  });
  return [...new Set<string>(names)];
}

export type GameProblem = {
  game: string;
  reason: "missing" | "needsRom" | "unavailable";
};

/** The games of a file that this website can't make. */
export function findGameProblems(
  yaml: string,
  choices: readonly GameChoice[],
): GameProblem[] {
  return readGames(yaml).flatMap((game: string): GameProblem[] => {
    const choice: GameChoice | undefined = choices.find(
      ({ name }: GameChoice): boolean => name === game,
    );
    if (!choice) return [{ game, reason: "missing" }];
    if (choice.isAvailable) return [];
    return [{ game, reason: choice.needsRom ? "needsRom" : "unavailable" }];
  });
}

/** Changes the text as little as possible, so that its comments stay. */
function edit(yaml: string, change: (document: Document) => void): string {
  const document: Document | null = parseOne(yaml);
  if (!document) return yaml;
  change(document);
  return write(document);
}

export const withPlayerName = (yaml: string, name: string): string =>
  edit(yaml, (document: Document): void => document.set("name", name));

/** Undefined takes an option out, which makes it as usual again. */
export function withOptions(
  yaml: string,
  game: string,
  values: Readonly<Record<string, unknown>>,
): string {
  return edit(yaml, (document: Document): void => {
    if (!isMap(document.get(game))) {
      document.set(game, document.createNode({}));
    }
    const options = document.get(game) as YAMLMap;
    // One option for each line.
    options.flow = false;
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) options.delete(key);
      else options.set(key, document.createNode(value));
    }
  });
}

function toNumber(value: unknown): number | null {
  const number: number =
    typeof value === "number" || (typeof value === "string" && value !== "")
      ? Number(value)
      : NaN;
  return Number.isInteger(number) ? number : null;
}

/** Options can have several values with weights. This is the only one, if so. */
function withoutWeights(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const likely: [string, unknown][] = Object.entries(value).filter(
    ([, weight]: [string, unknown]): boolean =>
      typeof weight === "number" && weight > 0,
  );
  return likely.length === 1 ? likely[0]?.[0] : undefined;
}

function readSingle(option: GameOption, value: unknown): OptionValue | null {
  const single: unknown = withoutWeights(value);
  if (option.type === "toggle") {
    if (single === "random") return single;
    if ([true, "true", 1, "1"].includes(single as string)) return true;
    if ([false, "false", 0, "0"].includes(single as string)) return false;
    return null;
  }
  if (option.type === "range") {
    const number: number | null = toNumber(single);
    if (number !== null) return number;
  }
  if (typeof single === "string") return single;
  return typeof single === "number" || typeof single === "boolean"
    ? String(single)
    : null;
}

/** What an option is set to, or null when only the YAML can tell. */
export function readOption(
  option: GameOption,
  value: unknown,
): OptionValue | null {
  if (option.type === "other") return null;
  if (value === undefined) return option.default;
  if (option.type === "set") {
    return Array.isArray(value) ? value.map(String) : null;
  }
  if (option.type === "counter") {
    if (!isRecord(value)) return null;
    const counts: [string, number | null][] = Object.entries(value).map(
      ([key, count]: [string, unknown]): [string, number | null] => [
        key,
        toNumber(count),
      ],
    );
    return counts.some(([, count]): boolean => count === null)
      ? null
      : (Object.fromEntries(counts) as Record<string, number>);
  }
  return readSingle(option, value);
}
