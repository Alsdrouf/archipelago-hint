import type { HintState, LinkedHint } from "@/lib/hint-links";
import type { HintPlayer, RoomHint } from "@/lib/hint-store";
import type { ItemKind } from "@/lib/server-feed";

/**
 * The search language for hints, for example:
 * (status: open and inTheWorldOf: me) or (status: blocked and itemFor: me)
 */

type Test = (hint: LinkedHint) => boolean;

type Token = {
  type: "word" | "quoted" | "(" | ")" | ":";
  text: string;
  start: number;
  end: number;
  /** False for a quote that is still being typed. */
  closed: boolean;
};

type Field = {
  name: string;
  description: string;
  /** Returns null when the value can never be right. */
  test: (value: Value, context: QueryContext) => Test | null;
  values: (context: QueryContext) => QueryOption[];
};

type Value = { text: string; quoted: boolean };

/** A piece of the query as typed. All pieces together are the whole text. */
export type QueryPart =
  | { type: "text" | "operator" | "mistake"; text: string }
  | {
      type: "filter";
      /** Where the filter starts in the query. */
      start: number;
      name: string;
      value: string;
      about: FilterSubject;
    };

/** What a filter's value stands for, which decides its colour. */
export type FilterSubject =
  | { type: "status"; state: HintState }
  | { type: "kind"; kind: ItemKind }
  | { type: "player"; slot: number }
  | { type: "other" };

type QueryOption = { value: string; description?: string };

/** What the room contains, to understand names and to suggest them. */
export type QueryContext = {
  selfSlot: number;
  players: readonly HintPlayer[];
  games: readonly string[];
  items: readonly string[];
  locations: readonly string[];
};

export type ParsedQuery =
  | { ok: true; test: Test }
  | { ok: false; message: string };

export type QuerySuggestion = {
  /** The text to put in place of what is being typed. */
  insert: string;
  label: string;
  description?: string;
};

export type QuerySuggestions = {
  /** The part of the query that a suggestion replaces. */
  start: number;
  end: number;
  options: QuerySuggestion[];
};

const MAX_SUGGESTIONS: number = 50;
const OPERATORS: readonly string[] = ["and", "or", "not"];

const STATUSES: readonly { value: HintState | "any"; description: string }[] = [
  { value: "open", description: "Can be done now" },
  { value: "blocked", description: "Needs another hint first" },
  { value: "found", description: "Already done" },
  { value: "any", description: "Found hints too" },
];

const KINDS: readonly { value: ItemKind }[] = [
  { value: "progression" },
  { value: "useful" },
  { value: "filler" },
  { value: "trap" },
];

function includes(text: string, part: string): boolean {
  return text.toLowerCase().includes(part.toLowerCase());
}

function equals(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Accepts the start of a word, so that results follow the typing. */
function pickValue<T extends string>(
  options: readonly { value: T }[],
  { text }: Value,
): T | undefined {
  return options.find(({ value }: { value: T }): boolean =>
    value.startsWith(text.toLowerCase()),
  )?.value;
}

/** Matches a player by "me", their full name, or else part of their name. */
function playerTest(
  { text, quoted }: Value,
  { players, selfSlot }: QueryContext,
): (player: HintPlayer) => boolean {
  if (!quoted && equals(text, "me")) {
    return (player: HintPlayer): boolean =>
      player.slot === selfSlot || player.members.includes(selfSlot);
  }
  const isExact: boolean = players.some((player: HintPlayer): boolean =>
    equals(player.name, text),
  );
  return (player: HintPlayer): boolean =>
    isExact ? equals(player.name, text) : includes(player.name, text);
}

function playerValues({ players, selfSlot }: QueryContext): QueryOption[] {
  return [
    { value: "me", description: "You" },
    ...players
      .filter((player: HintPlayer): boolean => player.slot !== selfSlot)
      .map(
        (player: HintPlayer): QueryOption => ({
          value: player.name,
          description: player.game,
        }),
      ),
  ];
}

const toOption = (value: string): QueryOption => ({ value });

const FIELDS: readonly Field[] = [
  {
    name: "status",
    description: "Open, blocked or found",
    test: (value: Value): Test | null => {
      const status: HintState | "any" | undefined = pickValue(STATUSES, value);
      if (!status) return null;
      return (hint: LinkedHint): boolean =>
        status === "any" || hint.state === status;
    },
    values: (): QueryOption[] => [...STATUSES],
  },
  {
    name: "itemFor",
    description: "Who receives the item",
    test: (value: Value, context: QueryContext): Test => {
      const matches: (player: HintPlayer) => boolean = playerTest(
        value,
        context,
      );
      return (hint: LinkedHint): boolean => matches(hint.receiver);
    },
    values: playerValues,
  },
  {
    name: "inTheWorldOf",
    description: "Who has to find it",
    test: (value: Value, context: QueryContext): Test => {
      const matches: (player: HintPlayer) => boolean = playerTest(
        value,
        context,
      );
      return (hint: LinkedHint): boolean => matches(hint.finder);
    },
    values: playerValues,
  },
  {
    name: "priority",
    description: "Who starred it",
    test: (value: Value, context: QueryContext): Test => {
      if (!value.quoted && equals(value.text, "any")) {
        return (hint: LinkedHint): boolean => hint.wantedBy.length > 0;
      }
      if (!value.quoted && equals(value.text, "none")) {
        return (hint: LinkedHint): boolean => hint.wantedBy.length === 0;
      }
      const matches: (player: HintPlayer) => boolean = playerTest(
        value,
        context,
      );
      return (hint: LinkedHint): boolean => hint.wantedBy.some(matches);
    },
    values: (context: QueryContext): QueryOption[] => [
      { value: "any", description: "Starred by someone" },
      { value: "none", description: "Not starred" },
      ...playerValues(context),
    ],
  },
  {
    name: "item",
    description: "Item name",
    test:
      ({ text }: Value): Test =>
      (hint: LinkedHint): boolean =>
        includes(hint.item, text),
    values: ({ items }: QueryContext): QueryOption[] => items.map(toOption),
  },
  {
    name: "location",
    description: "Location or entrance name",
    test:
      ({ text }: Value): Test =>
      (hint: LinkedHint): boolean =>
        includes(hint.location, text) || includes(hint.entrance, text),
    values: ({ locations }: QueryContext): QueryOption[] =>
      locations.map(toOption),
  },
  {
    name: "type",
    description: "Progression, useful, filler or trap",
    test: (value: Value): Test | null => {
      const kind: ItemKind | undefined = pickValue(KINDS, value);
      return kind
        ? (hint: LinkedHint): boolean => hint.kind === kind
        : null;
    },
    values: (): QueryOption[] => [...KINDS],
  },
  {
    name: "game",
    description: "Game of the receiver or the finder",
    test:
      ({ text }: Value): Test =>
      (hint: LinkedHint): boolean =>
        includes(hint.receiver.game, text) || includes(hint.finder.game, text),
    values: ({ games }: QueryContext): QueryOption[] => games.map(toOption),
  },
];

function findField(name: string): Field | undefined {
  return FIELDS.find((field: Field): boolean => equals(field.name, name));
}

export function createQueryContext(
  hints: readonly RoomHint[],
  selfSlot: number,
): QueryContext {
  const players: Map<number, HintPlayer> = new Map<number, HintPlayer>();
  const games: Set<string> = new Set<string>();
  const items: Set<string> = new Set<string>();
  const locations: Set<string> = new Set<string>();
  for (const hint of hints) {
    for (const player of [hint.receiver, hint.finder, ...hint.wantedBy]) {
      players.set(player.slot, player);
      if (player.game) games.add(player.game);
    }
    items.add(hint.item);
    locations.add(hint.location);
  }
  const sorted = (names: Iterable<string>): string[] =>
    [...names].sort((a: string, b: string): number => a.localeCompare(b));
  return {
    selfSlot,
    players: [...players.values()].sort(
      (a: HintPlayer, b: HintPlayer): number => a.name.localeCompare(b.name),
    ),
    games: sorted(games),
    items: sorted(items),
    locations: sorted(locations),
  };
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/"([^"]*)("?)|[():]|[^\s():"]+/g)) {
    const raw: string = match[0];
    const [, quoted, endQuote]: (string | undefined)[] = match;
    const start: number = match.index;
    const end: number = start + raw.length;
    if (quoted !== undefined) {
      const closed: boolean = endQuote === '"';
      tokens.push({ type: "quoted", text: quoted, start, end, closed });
    } else {
      const type: Token["type"] =
        raw === "(" || raw === ")" || raw === ":" ? raw : "word";
      tokens.push({ type, text: raw, start, end, closed: true });
    }
  }
  return tokens;
}

function describeValue(
  field: Field,
  value: Value,
  { players, selfSlot }: QueryContext,
): FilterSubject {
  if (field.name === "status") {
    const state: HintState | "any" | undefined = pickValue(STATUSES, value);
    return state && state !== "any"
      ? { type: "status", state }
      : { type: "other" };
  }
  if (field.name === "type") {
    const kind: ItemKind | undefined = pickValue(KINDS, value);
    return kind ? { type: "kind", kind } : { type: "other" };
  }
  if (field.values !== playerValues && field.name !== "priority") {
    return { type: "other" };
  }
  const slot: number | undefined =
    !value.quoted && equals(value.text, "me")
      ? selfSlot
      : players.find((player: HintPlayer): boolean =>
          equals(player.name, value.text),
        )?.slot;
  return slot === undefined ? { type: "other" } : { type: "player", slot };
}

/** Splits the query into parts, to show finished filters as tags. */
export function getQueryParts(
  text: string,
  context: QueryContext,
): QueryPart[] {
  const tokens: Token[] = tokenize(text);
  const parts: QueryPart[] = [];
  let done: number = 0;
  const add = (part: QueryPart, start: number, end: number): void => {
    if (start > done) parts.push({ type: "text", text: text.slice(done, start) });
    parts.push(part);
    done = end;
  };

  for (let index: number = 0; index < tokens.length; index += 1) {
    const token: Token | undefined = tokens[index];
    if (!token) break;
    if (token.type !== "word") continue;
    if (tokens[index + 1]?.type !== ":") {
      if (isOperator(token)) {
        add({ type: "operator", text: token.text }, token.start, token.end);
      }
      continue;
    }
    const field: Field | undefined = findField(token.text);
    if (!field) {
      add({ type: "mistake", text: token.text }, token.start, token.end);
      continue;
    }
    const typed: Token | undefined = tokens[index + 2];
    if ((typed?.type !== "word" && typed?.type !== "quoted") || !typed.closed) {
      continue;
    }
    const value: Value = { text: typed.text, quoted: typed.type === "quoted" };
    if (field.test(value, context)) {
      add(
        {
          type: "filter",
          start: token.start,
          name: text.slice(token.start, typed.start),
          value: text.slice(typed.start, typed.end),
          about: describeValue(field, value, context),
        },
        token.start,
        typed.end,
      );
    } else {
      add({ type: "mistake", text: text.slice(typed.start, typed.end) }, typed.start, typed.end);
    }
    index += 2;
  }
  if (done < text.length) parts.push({ type: "text", text: text.slice(done) });
  return parts;
}

function isOperator(token: Token | undefined, name?: string): boolean {
  return (
    token?.type === "word" &&
    (name
      ? equals(token.text, name)
      : OPERATORS.includes(token.text.toLowerCase()))
  );
}

/**
 * Takes the filter starting at the given place out of the query, along with
 * the "not", "and", "or" or empty brackets that would be left behind.
 */
export function removeFilter(text: string, start: number): string {
  const tokens: Token[] = tokenize(text);
  let first: number = tokens.findIndex(
    (token: Token): boolean => token.start === start,
  );
  if (first < 0) return text;
  let last: number = Math.min(first + 2, tokens.length - 1);

  // A word after ":" is a value, even when it reads like an operator.
  const isOperatorAt = (index: number, name?: string): boolean =>
    isOperator(tokens[index], name) && tokens[index - 1]?.type !== ":";
  const skipNots = (): void => {
    while (isOperatorAt(first - 1, "not")) first -= 1;
  };

  skipNots();
  while (tokens[first - 1]?.type === "(" && tokens[last + 1]?.type === ")") {
    first -= 1;
    last += 1;
    skipNots();
  }

  // "and" binds tighter than "or", so it goes first: "a or b and c" without b
  // is "a or c". Terms next to each other are joined by an unwritten "and".
  const before: Token | undefined = tokens[first - 1];
  const after: Token | undefined = tokens[last + 1];
  const orBefore: boolean = isOperatorAt(first - 1, "or");
  const orAfter: boolean = isOperatorAt(last + 1, "or");
  const joinsBefore: boolean = !!before && before.type !== "(" && !orBefore;
  const joinsAfter: boolean = !!after && after.type !== ")" && !orAfter;
  if (isOperatorAt(first - 1, "and")) first -= 1;
  else if (isOperatorAt(last + 1, "and")) last += 1;
  else if (!joinsBefore && !joinsAfter) {
    if (orBefore) first -= 1;
    else if (orAfter) last += 1;
  }

  const left: string = text.slice(0, tokens[first]?.start).trimEnd();
  const rest: string = text.slice(tokens[last]?.end);
  const right: string = rest.trimStart();
  if (!left) return right;
  if (!right) return left + rest;
  const isTight: boolean = left.endsWith("(") || right.startsWith(")");
  return `${left}${isTight ? "" : " "}${right}`;
}

class QueryError extends Error {}

export function parseQuery(text: string, context: QueryContext): ParsedQuery {
  const tokens: Token[] = tokenize(text);
  let position: number = 0;
  const hasStatus: boolean = tokens.some(
    (token: Token, index: number): boolean =>
      token.type === "word" &&
      equals(token.text, "status") &&
      tokens[index + 1]?.type === ":",
  );
  const peek = (offset: number = 0): Token | undefined =>
    tokens[position + offset];

  function parseOr(): Test {
    const tests: Test[] = [parseAnd()];
    while (isOperator(peek(), "or")) {
      position += 1;
      tests.push(parseAnd());
    }
    return (hint: LinkedHint): boolean =>
      tests.some((test: Test): boolean => test(hint));
  }

  function parseAnd(): Test {
    const tests: Test[] = [parseNot()];
    // Terms next to each other must all match, so "and" can be left out.
    while (peek() && peek()?.type !== ")" && !isOperator(peek(), "or")) {
      if (isOperator(peek(), "and")) position += 1;
      tests.push(parseNot());
    }
    return (hint: LinkedHint): boolean =>
      tests.every((test: Test): boolean => test(hint));
  }

  function parseNot(): Test {
    if (!isOperator(peek(), "not")) return parseTerm();
    position += 1;
    const test: Test = parseNot();
    return (hint: LinkedHint): boolean => !test(hint);
  }

  function parseTerm(): Test {
    const token: Token | undefined = peek();
    const previous: Token | undefined = peek(-1);
    if (!token || token.type === ")" || isOperator(token)) {
      throw new QueryError(
        previous
          ? `Add something after "${previous.text}".`
          : `Add something before "${token?.text ?? ""}".`,
      );
    }
    position += 1;
    if (token.type === "(") {
      const test: Test = parseOr();
      if (peek()?.type !== ")") throw new QueryError('Close the "(".');
      position += 1;
      return test;
    }
    if (token.type === ":") {
      throw new QueryError('Add a filter name before ":".');
    }
    if (!token.closed) throw new QueryError("Close the quote.");
    if (token.type === "word" && peek()?.type === ":") {
      position += 1;
      return parseField(token);
    }
    return (hint: LinkedHint): boolean =>
      [
        hint.item,
        hint.location,
        hint.entrance,
        hint.receiver.name,
        hint.receiver.game,
        hint.finder.name,
        hint.finder.game,
      ].some((part: string): boolean => includes(part, token.text));
  }

  function parseField(name: Token): Test {
    const field: Field | undefined = findField(name.text);
    if (!field) {
      throw new QueryError(
        `There is no "${name.text}" filter. Put text containing ":" in quotes.`,
      );
    }
    const value: Token | undefined = peek();
    if (value?.type !== "word" && value?.type !== "quoted") {
      throw new QueryError(`Add a value after "${field.name}:".`);
    }
    if (!value.closed) throw new QueryError("Close the quote.");
    position += 1;
    const test: Test | null = field.test(
      { text: value.text, quoted: value.type === "quoted" },
      context,
    );
    if (!test) {
      const allowed: string = field
        .values(context)
        .map((option: QueryOption): string => option.value)
        .join(", ");
      throw new QueryError(`"${field.name}:" can be ${allowed}.`);
    }
    return test;
  }

  try {
    const test: Test = tokens.length > 0 ? parseOr() : (): boolean => true;
    if (peek()) throw new QueryError('There is a ")" too many.');
    return {
      ok: true,
      // Done hints would bury the rest, so they only show when asked for.
      test: hasStatus
        ? test
        : (hint: LinkedHint): boolean => !hint.found && test(hint),
    };
  } catch (error) {
    if (error instanceof QueryError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

function quoteIfNeeded(value: string): string {
  const isPlain: boolean = /^[^\s():"]+$/.test(value);
  return isPlain && !OPERATORS.includes(value.toLowerCase())
    ? value
    : `"${value}"`;
}

export function getQuerySuggestions(
  text: string,
  caret: number,
  context: QueryContext,
): QuerySuggestions {
  const tokens: Token[] = tokenize(text);
  const current: Token | undefined = tokens.find(
    (token: Token): boolean =>
      token.start < caret &&
      caret <= token.end &&
      (token.type === "word" ||
        (token.type === "quoted" && (!token.closed || caret < token.end))),
  );
  const before: Token[] = tokens.filter(
    (token: Token): boolean => token !== current && token.end <= caret,
  );
  const typed: string = text
    .slice(current?.start ?? caret, caret)
    .replace(/^"/, "");
  const range: { start: number; end: number } = {
    start: current?.start ?? caret,
    end: current?.end ?? caret,
  };
  const previous: Token | undefined = before.at(-1);
  const beforePrevious: Token | undefined = before.at(-2);

  if (previous?.type === ":") {
    const field: Field | undefined = findField(beforePrevious?.text ?? "");
    const space: string = /\s$/.test(text.slice(0, range.start)) ? "" : " ";
    return {
      ...range,
      options: (field?.values(context) ?? [])
        .filter(({ value }: QueryOption): boolean => includes(value, typed))
        // Names starting with what was typed are the likeliest.
        .sort(
          (a: QueryOption, b: QueryOption): number =>
            Number(b.value.toLowerCase().startsWith(typed.toLowerCase())) -
            Number(a.value.toLowerCase().startsWith(typed.toLowerCase())),
        )
        .slice(0, MAX_SUGGESTIONS)
        .map(
          ({ value, description }: QueryOption): QuerySuggestion => ({
            insert: `${space}${quoteIfNeeded(value)} `,
            label: value,
            description,
          }),
        ),
    };
  }
  if (current?.type === "quoted") return { ...range, options: [] };

  const startsTerm: boolean =
    !previous ||
    previous.type === "(" ||
    (isOperator(previous) && beforePrevious?.type !== ":");
  const depth: number = before.reduce(
    (total: number, { type }: Token): number =>
      total + (type === "(" ? 1 : type === ")" ? -1 : 0),
    0,
  );
  const gap: string = previous?.type === ")" && range.start === previous.end ? " " : "";
  const fields: QuerySuggestion[] = FIELDS.map(
    ({ name, description }: Field): QuerySuggestion => ({
      insert: `${name}: `,
      label: `${name}:`,
      description,
    }),
  );
  const not: QuerySuggestion = {
    insert: "not ",
    label: "not",
    description: "Leave out what follows",
  };
  const joiners: QuerySuggestion[] = [
    { insert: `${gap}and `, label: "and", description: "Both must match" },
    { insert: `${gap}or `, label: "or", description: "Either can match" },
    ...(depth > 0
      ? [{ insert: ") ", label: ")", description: "Close the group" }]
      : []),
  ];
  const options: QuerySuggestion[] = startsTerm
    ? [
        ...fields,
        not,
        { insert: "(", label: "(", description: "Start a group" },
      ]
    : typed
      ? [...joiners, ...fields, not]
      : joiners;
  return {
    ...range,
    options: options.filter(({ label }: QuerySuggestion): boolean =>
      label.toLowerCase().startsWith(typed.toLowerCase()),
    ),
  };
}

const STATE_ORDER: Record<HintState, number> = { open: 0, blocked: 1, found: 2 };

/** The matching hints, with priorities and then what can be done now first. */
export function searchHints(
  hints: readonly LinkedHint[],
  query: ParsedQuery,
): LinkedHint[] {
  if (!query.ok) return [];
  return hints
    .filter(query.test)
    .sort(
      (a: LinkedHint, b: LinkedHint): number =>
        b.wantedBy.length - a.wantedBy.length ||
        STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
        b.unlocks - a.unlocks ||
        a.item.localeCompare(b.item) ||
        a.location.localeCompare(b.location),
    );
}
