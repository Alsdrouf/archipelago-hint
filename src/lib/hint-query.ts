import type { GameOption } from "@api/contract";

import type { CheckState } from "@/lib/check-store";
import type { HintState, LinkedHint } from "@/lib/hint-links";
import type { HintPlayer, RoomHint } from "@/lib/hint-store";
import type { ReceivedItem } from "@/lib/item-store";
import type { ItemKind } from "@/lib/server-feed";

/**
 * Raise this when a filter is renamed or removed, or means something else. It
 * deletes every filter that users saved, since those could be wrong by then.
 * Adding a filter or a value needs no change.
 */
export const QUERY_VERSION: number = 1;

/**
 * The search language for hints, checks and items, for example:
 * (status: open and inTheWorldOf: me) or (status: blocked and itemFor: me)
 */

/** An option of a game, with what the YAML has for it. */
export type SearchedOption = {
  option: GameOption;
  category: string;
  raw: unknown;
};

/** What can be searched: a hint, a check (maybe hinted), an item or an option. */
export type QuerySubject = {
  state?: HintState | CheckState;
  /** Whether it is left out unless the query asks for a status. */
  done: boolean;
  location: string;
  hint?: LinkedHint | undefined;
  received?: ReceivedItem;
  option?: SearchedOption;
  /** Who the item was for, where that isn't always the same player. */
  receiver?: HintPlayer;
  /** Undefined when it isn't known. */
  reachable?: boolean | undefined;
};

type Test = (subject: QuerySubject) => boolean;

/** Makes something of a query, such as a test, from its parts. */
export type QueryBuilder<T> = {
  all: (parts: T[]) => T;
  some: (parts: T[]) => T;
  not: (part: T) => T;
  word: (text: string) => T;
  /** Null when the value can never be right. */
  filter: (field: QueryField, value: QueryValue) => T | null;
};

export type BuiltQuery<T> =
  { ok: true; result: T } | { ok: false; message: string };

type HintTest = (hint: LinkedHint) => boolean;

type Token = {
  type: "word" | "quoted" | "(" | ")" | ":";
  text: string;
  start: number;
  end: number;
  /** False for a quote that is still being typed. */
  closed: boolean;
};

export type QueryField = {
  name: string;
  description: string;
  /** Returns null when the value can never be right. */
  test: (value: QueryValue, context: QueryContext) => Test | null;
  values: (context: QueryContext) => QueryOption[];
  /** What a value stands for, if it has a colour of its own. */
  describe?: (value: QueryValue, context: QueryContext) => FilterSubject;
};

/** The filters of a table, and the texts that plain words are looked for in. */
export type QueryLanguage = {
  fields: readonly QueryField[];
  texts: (subject: QuerySubject) => readonly (string | undefined)[];
};

export type QueryValue = { text: string; quoted: boolean };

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
  | { type: "status"; state: HintState | CheckState }
  | { type: "kind"; kind: ItemKind }
  | { type: "player"; slot: number }
  | { type: "color"; color: string }
  | { type: "other" };

export type QueryOption = { value: string; description?: string };

/** The connected player. The alias is the same as the name if none is set. */
export type QuerySelf = { slot: number; name: string; alias: string };

/** What the room contains, to understand names and to suggest them. */
export type QueryContext = {
  language: QueryLanguage;
  self: QuerySelf;
  players: readonly HintPlayer[];
  games: readonly string[];
  items: readonly string[];
  locations: readonly string[];
};

export type ParsedQuery =
  { ok: true; test: Test } | { ok: false; message: string };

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

const OPERATORS: readonly string[] = ["and", "or", "not"];

type StatusOption<State extends string> = {
  value: State | "any";
  description: string;
};

const HINT_STATUSES: readonly StatusOption<HintState>[] = [
  { value: "open", description: "Can be done now" },
  { value: "blocked", description: "Needs another hint or item first" },
  { value: "found", description: "Already done" },
  { value: "any", description: "Found hints too" },
];

const CHECK_STATUSES: readonly StatusOption<CheckState>[] = [
  { value: "left", description: "Not done, and no hint says it is blocked" },
  { value: "blocked", description: "Needs another hint or item first" },
  { value: "done", description: "Already checked" },
  { value: "any", description: "Done checks too" },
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
  { text }: QueryValue,
): T | undefined {
  return options.find(({ value }: { value: T }): boolean =>
    value.startsWith(text.toLowerCase()),
  )?.value;
}

/** "me" is short for the connected player's own name. */
function isSelf({ text, quoted }: QueryValue, { self }: QueryContext): boolean {
  return (
    (!quoted && equals(text, "me")) ||
    equals(text, self.name) ||
    equals(text, self.alias)
  );
}

/** Matches a player by "me", their full name, or else part of their name. */
function playerTest(
  value: QueryValue,
  context: QueryContext,
): (player: HintPlayer) => boolean {
  const { text }: QueryValue = value;
  const { players, self }: QueryContext = context;
  if (isSelf(value, context)) {
    return (player: HintPlayer): boolean =>
      player.slot === self.slot || player.members.includes(self.slot);
  }
  const isExact: boolean = players.some((player: HintPlayer): boolean =>
    equals(player.name, text),
  );
  return (player: HintPlayer): boolean =>
    isExact ? equals(player.name, text) : includes(player.name, text);
}

function playerValues({ players, self }: QueryContext): QueryOption[] {
  const ownNames: string[] = [...new Set<string>([self.name, self.alias])];
  return [
    { value: "me", description: "You" },
    ...ownNames
      .filter((name: string): boolean => !equals(name, "me"))
      .map((name: string): QueryOption => ({
        value: name,
        description: "You, same as me",
      })),
    ...players
      .filter((player: HintPlayer): boolean => player.slot !== self.slot)
      .map((player: HintPlayer): QueryOption => ({
        value: player.name,
        description: player.game,
      })),
  ];
}

const toOption = (value: string): QueryOption => ({ value });

/** For filters about the hint. Checks without a hint never match. */
const onHint =
  (test: HintTest): Test =>
  ({ hint }: QuerySubject): boolean =>
    hint !== undefined && test(hint);

function describePlayer(
  value: QueryValue,
  context: QueryContext,
): FilterSubject {
  const slot: number | undefined = isSelf(value, context)
    ? context.self.slot
    : context.players.find((player: HintPlayer): boolean =>
        equals(player.name, value.text),
      )?.slot;
  return slot === undefined ? { type: "other" } : { type: "player", slot };
}

function statusField<State extends HintState | CheckState>(
  description: string,
  statuses: readonly StatusOption<State>[],
): QueryField {
  return {
    name: "status",
    description,
    test: (value: QueryValue): Test | null => {
      const status: State | "any" | undefined = pickValue(statuses, value);
      if (!status) return null;
      return ({ state }: QuerySubject): boolean =>
        status === "any" || state === status;
    },
    values: (): QueryOption[] => [...statuses],
    describe: (value: QueryValue): FilterSubject => {
      const state: State | "any" | undefined = pickValue(statuses, value);
      return state && state !== "any"
        ? { type: "status", state }
        : { type: "other" };
    },
  };
}

export function booleanField(
  name: string,
  description: string,
  descriptions: { true: string; false: string },
  test: Test,
): QueryField {
  const options: readonly { value: "true" | "false"; description: string }[] = [
    { value: "true", description: descriptions.true },
    { value: "false", description: descriptions.false },
  ];
  return {
    name,
    description,
    test: (value: QueryValue): Test | null => {
      const wanted: "true" | "false" | undefined = pickValue(options, value);
      if (!wanted) return null;
      return (subject: QuerySubject): boolean =>
        test(subject) === (wanted === "true");
    },
    values: (): QueryOption[] => [...options],
  };
}

function playerField(
  name: string,
  description: string,
  getPlayer: (subject: QuerySubject) => HintPlayer | undefined,
): QueryField {
  return {
    name,
    description,
    test: (value: QueryValue, context: QueryContext): Test => {
      const matches: (player: HintPlayer) => boolean = playerTest(
        value,
        context,
      );
      return (subject: QuerySubject): boolean => {
        const player: HintPlayer | undefined = getPlayer(subject);
        return player !== undefined && matches(player);
      };
    },
    values: playerValues,
    describe: describePlayer,
  };
}

const IS_BLOCKING: QueryField = booleanField(
  "isBlocking",
  "Whether other hints wait for it",
  { true: "Other hints wait for it", false: "Nothing waits for it" },
  onHint(({ unlocks }: LinkedHint): boolean => unlocks > 0),
);

const IS_HINTED: QueryField = booleanField(
  "isHinted",
  "Whether a hint tells what is there",
  { true: "The item is known", false: "No hint for it yet" },
  ({ hint }: QuerySubject): boolean => hint !== undefined,
);

const IS_REACHABLE: QueryField = booleanField(
  "isReachable",
  "Whether the game's rules allow it now",
  { true: "Can be done now", false: "Done, or needs more items" },
  ({ reachable }: QuerySubject): boolean => reachable === true,
);

const ITEM_FOR: QueryField = playerField(
  "itemFor",
  "Who receives the item",
  ({ hint }: QuerySubject): HintPlayer | undefined => hint?.receiver,
);

const IN_THE_WORLD_OF: QueryField = playerField(
  "inTheWorldOf",
  "Who has to find it",
  ({ hint }: QuerySubject): HintPlayer | undefined => hint?.finder,
);

const FROM: QueryField = playerField(
  "from",
  "Who found it",
  ({ received }: QuerySubject): HintPlayer | undefined => received?.sender,
);

const PRIORITY: QueryField = {
  name: "priority",
  description: "Who starred it",
  test: (value: QueryValue, context: QueryContext): Test => {
    const isStarred: Test = onHint(
      ({ wantedBy }: LinkedHint): boolean => wantedBy.length > 0,
    );
    if (!value.quoted && equals(value.text, "any")) return isStarred;
    if (!value.quoted && equals(value.text, "none")) {
      return (subject: QuerySubject): boolean => !isStarred(subject);
    }
    const matches: (player: HintPlayer) => boolean = playerTest(value, context);
    return onHint(({ wantedBy }: LinkedHint): boolean =>
      wantedBy.some(matches),
    );
  },
  values: (context: QueryContext): QueryOption[] => [
    { value: "any", description: "Starred by someone" },
    { value: "none", description: "Not starred" },
    ...playerValues(context),
  ],
  describe: describePlayer,
};

const ITEM: QueryField = {
  name: "item",
  description: "Item name",
  test:
    ({ text }: QueryValue): Test =>
    ({ hint, received }: QuerySubject): boolean =>
      includes((hint ?? received)?.item ?? "", text),
  values: ({ items }: QueryContext): QueryOption[] => items.map(toOption),
};

const LOCATION: QueryField = {
  name: "location",
  description: "Location or entrance name",
  test:
    ({ text }: QueryValue): Test =>
    ({ location, hint }: QuerySubject): boolean =>
      includes(location, text) || includes(hint?.entrance ?? "", text),
  values: ({ locations }: QueryContext): QueryOption[] =>
    locations.map(toOption),
};

const TYPE: QueryField = {
  name: "type",
  description: "Progression, useful, filler or trap",
  test: (value: QueryValue): Test | null => {
    const kind: ItemKind | undefined = pickValue(KINDS, value);
    return kind
      ? ({ hint, received }: QuerySubject): boolean =>
          (hint ?? received)?.kind === kind
      : null;
  },
  values: (): QueryOption[] => [...KINDS],
  describe: (value: QueryValue): FilterSubject => {
    const kind: ItemKind | undefined = pickValue(KINDS, value);
    return kind ? { type: "kind", kind } : { type: "other" };
  },
};

const GAME: QueryField = {
  name: "game",
  description: "Game of the receiver or the finder",
  test: ({ text }: QueryValue): Test =>
    onHint(
      ({ receiver, finder }: LinkedHint): boolean =>
        includes(receiver.game, text) || includes(finder.game, text),
    ),
  values: ({ games }: QueryContext): QueryOption[] => games.map(toOption),
};

export const HINT_LANGUAGE: QueryLanguage = {
  fields: [
    statusField("Open, blocked or found", HINT_STATUSES),
    IS_BLOCKING,
    ITEM_FOR,
    IN_THE_WORLD_OF,
    PRIORITY,
    ITEM,
    LOCATION,
    TYPE,
    GAME,
  ],
  texts: ({ location, hint }: QuerySubject): (string | undefined)[] => [
    location,
    hint?.item,
    hint?.entrance,
    hint?.receiver.name,
    hint?.receiver.game,
    hint?.finder.name,
    hint?.finder.game,
  ],
};

/** Checks are all in the connected player's world, so that isn't searched. */
export const CHECK_LANGUAGE: QueryLanguage = {
  fields: [
    statusField("Left, blocked or done", CHECK_STATUSES),
    IS_REACHABLE,
    IS_HINTED,
    IS_BLOCKING,
    ITEM_FOR,
    PRIORITY,
    ITEM,
    LOCATION,
    TYPE,
  ],
  texts: ({ location, hint }: QuerySubject): (string | undefined)[] => [
    location,
    hint?.item,
    hint?.entrance,
    hint?.receiver.name,
  ],
};

export const ITEM_LANGUAGE: QueryLanguage = {
  fields: [TYPE, FROM, ITEM, LOCATION],
  texts: ({ location, received }: QuerySubject): (string | undefined)[] => [
    location,
    received?.item,
    received?.sender?.name,
  ],
};

const TO: QueryField = playerField(
  "to",
  "Who got it",
  ({ receiver }: QuerySubject): HintPlayer | undefined => receiver,
);

export const HISTORY_LANGUAGE: QueryLanguage = {
  fields: [TYPE, FROM, TO, ITEM, LOCATION],
  texts: (subject: QuerySubject): (string | undefined)[] => [
    ...ITEM_LANGUAGE.texts(subject),
    subject.receiver?.name,
  ],
};

/** Names to understand and suggest on top of those in the hints. */
type QueryNames = {
  players?: readonly HintPlayer[];
  items?: readonly string[];
  locations?: readonly string[];
};

function findField(
  name: string,
  { language }: QueryContext,
): QueryField | undefined {
  return language.fields.find((field: QueryField): boolean =>
    equals(field.name, name),
  );
}

export function createQueryContext(
  hints: readonly RoomHint[],
  self: QuerySelf,
  language: QueryLanguage = HINT_LANGUAGE,
  names: QueryNames = {},
): QueryContext {
  const players: Map<number, HintPlayer> = new Map<number, HintPlayer>(
    names.players?.map((player: HintPlayer): [number, HintPlayer] => [
      player.slot,
      player,
    ]),
  );
  const games: Set<string> = new Set<string>();
  const items: Set<string> = new Set<string>(names.items);
  const locations: Set<string> = new Set<string>(names.locations);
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
    language,
    self,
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

/** Splits the query into parts, to show finished filters as tags. */
export function getQueryParts(
  text: string,
  context: QueryContext,
): QueryPart[] {
  const tokens: Token[] = tokenize(text);
  const parts: QueryPart[] = [];
  let done: number = 0;
  const add = (part: QueryPart, start: number, end: number): void => {
    if (start > done)
      parts.push({ type: "text", text: text.slice(done, start) });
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
    const field: QueryField | undefined = findField(token.text, context);
    if (!field) {
      add({ type: "mistake", text: token.text }, token.start, token.end);
      continue;
    }
    const typed: Token | undefined = tokens[index + 2];
    if ((typed?.type !== "word" && typed?.type !== "quoted") || !typed.closed) {
      continue;
    }
    const value: QueryValue = {
      text: typed.text,
      quoted: typed.type === "quoted",
    };
    if (field.test(value, context)) {
      add(
        {
          type: "filter",
          start: token.start,
          name: text.slice(token.start, typed.start),
          value: text.slice(typed.start, typed.end),
          about: field.describe?.(value, context) ?? { type: "other" },
        },
        token.start,
        typed.end,
      );
    } else {
      add(
        { type: "mistake", text: text.slice(typed.start, typed.end) },
        typed.start,
        typed.end,
      );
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

/** Reads a query, and builds what it means. */
export function buildQuery<T>(
  text: string,
  context: QueryContext,
  { all, some, not, word, filter }: QueryBuilder<T>,
): BuiltQuery<T> {
  const tokens: Token[] = tokenize(text);
  let position: number = 0;
  const peek = (offset: number = 0): Token | undefined =>
    tokens[position + offset];

  function parseOr(): T {
    const parts: T[] = [parseAnd()];
    while (isOperator(peek(), "or")) {
      position += 1;
      parts.push(parseAnd());
    }
    return some(parts);
  }

  function parseAnd(): T {
    const parts: T[] = [parseNot()];
    // Terms next to each other must all match, so "and" can be left out.
    while (peek() && peek()?.type !== ")" && !isOperator(peek(), "or")) {
      if (isOperator(peek(), "and")) position += 1;
      parts.push(parseNot());
    }
    return all(parts);
  }

  function parseNot(): T {
    if (!isOperator(peek(), "not")) return parseTerm();
    position += 1;
    return not(parseNot());
  }

  function parseTerm(): T {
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
      const group: T = parseOr();
      if (peek()?.type !== ")") throw new QueryError('Close the "(".');
      position += 1;
      return group;
    }
    if (token.type === ":") {
      throw new QueryError('Add a filter name before ":".');
    }
    if (!token.closed) throw new QueryError("Close the quote.");
    if (token.type === "word" && peek()?.type === ":") {
      position += 1;
      return parseField(token);
    }
    return word(token.text);
  }

  function parseField(name: Token): T {
    const field: QueryField | undefined = findField(name.text, context);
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
    const built: T | null = filter(field, {
      text: value.text,
      quoted: value.type === "quoted",
    });
    if (built === null) {
      const allowed: string = field
        .values(context)
        .map((option: QueryOption): string => option.value)
        .join(", ");
      throw new QueryError(`"${field.name}:" can be ${allowed}.`);
    }
    return built;
  }

  try {
    const result: T = tokens.length > 0 ? parseOr() : all([]);
    if (peek()) throw new QueryError('There is a ")" too many.');
    return { ok: true, result };
  } catch (error) {
    if (error instanceof QueryError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

export function parseQuery(text: string, context: QueryContext): ParsedQuery {
  const used: Set<string> = new Set<string>();
  const built: BuiltQuery<Test> = buildQuery<Test>(text, context, {
    all:
      (tests: Test[]): Test =>
      (subject: QuerySubject): boolean =>
        tests.every((test: Test): boolean => test(subject)),
    some:
      (tests: Test[]): Test =>
      (subject: QuerySubject): boolean =>
        tests.some((test: Test): boolean => test(subject)),
    not:
      (test: Test): Test =>
      (subject: QuerySubject): boolean =>
        !test(subject),
    word:
      (word: string): Test =>
      (subject: QuerySubject): boolean =>
        context.language
          .texts(subject)
          .some((part: string | undefined): boolean =>
            includes(part ?? "", word),
          ),
    filter: (field: QueryField, value: QueryValue): Test | null => {
      used.add(field.name);
      return field.test(value, context);
    },
  });
  if (!built.ok) return built;
  const { result: test }: { result: Test } = built;
  return {
    ok: true,
    // Done hints would bury the rest, so they only show when asked for.
    test: used.has("status")
      ? test
      : (subject: QuerySubject): boolean => !subject.done && test(subject),
  };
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
    const field: QueryField | undefined = findField(
      beforePrevious?.text ?? "",
      context,
    );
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
        .map(({ value, description }: QueryOption): QuerySuggestion => ({
          insert: `${space}${quoteIfNeeded(value)} `,
          label: value,
          description,
        })),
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
  const gap: string =
    previous?.type === ")" && range.start === previous.end ? " " : "";
  const fields: QuerySuggestion[] = context.language.fields.map(
    ({ name, description }: QueryField): QuerySuggestion => ({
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

/** The other values for the filter at the caret, or null when there are none. */
export function getReplacements(
  text: string,
  caret: number,
  context: QueryContext,
): QuerySuggestions | null {
  const tokens: Token[] = tokenize(text);
  const index: number = tokens.findIndex(
    ({ type, start }: Token, at: number): boolean => {
      const value: Token | undefined = tokens[at + 2];
      return (
        type === "word" &&
        tokens[at + 1]?.type === ":" &&
        (value?.type === "word" || value?.type === "quoted") &&
        // Otherwise it is the name of the next filter.
        tokens[at + 3]?.type !== ":" &&
        start <= caret &&
        caret <= value.end
      );
    },
  );
  const name: Token | undefined = tokens[index];
  const current: Token | undefined = tokens[index + 2];
  if (!name || !current) return null;

  const options: QuerySuggestion[] = (
    findField(name.text, context)?.values(context) ?? []
  )
    .filter(
      ({ value }: QueryOption): boolean =>
        value.toLowerCase() !== current.text.toLowerCase(),
    )
    .map(({ value, description }: QueryOption): QuerySuggestion => ({
      insert: quoteIfNeeded(value),
      label: value,
      description,
    }));
  return options.length > 0
    ? { start: current.start, end: current.end, options }
    : null;
}

/**
 * Whether what was just typed is finished, so that a space can follow: the
 * colon of a filter, or a value that can't become another known one.
 */
export function isReadyForSpace(
  text: string,
  caret: number,
  context: QueryContext,
): boolean {
  if (/^[\s)]/.test(text.slice(caret))) return false;
  const tokens: Token[] = tokenize(text);
  const index: number = tokens.findIndex(
    ({ end }: Token): boolean => end === caret,
  );
  const token: Token | undefined = tokens[index];
  const isColon: boolean = token?.type === ":";
  const colon: Token | undefined = isColon ? token : tokens[index - 1];
  const name: Token | undefined = tokens[index - (isColon ? 1 : 2)];
  if (!token || colon?.type !== ":" || name?.type !== "word") return false;
  const field: QueryField | undefined = findField(name.text, context);
  if (!field) return false;
  if (isColon) return true;
  if (token.type === "quoted") return token.closed;
  if (token.type !== "word") return false;

  const typed: string = token.text.toLowerCase();
  const matches: QueryOption[] = field
    .values(context)
    .filter(({ value }: QueryOption): boolean =>
      value.toLowerCase().startsWith(typed),
    );
  return (
    matches.length > 0 &&
    matches.every(
      ({ value }: QueryOption): boolean => value.toLowerCase() === typed,
    )
  );
}

const STATE_ORDER: Record<HintState, number> = {
  open: 0,
  blocked: 1,
  found: 2,
};

/** The matching hints, with priorities and then what can be done now first. */
export function searchHints(
  hints: readonly LinkedHint[],
  query: ParsedQuery,
): LinkedHint[] {
  if (!query.ok) return [];
  return hints
    .filter((hint: LinkedHint): boolean =>
      query.test({
        state: hint.state,
        done: hint.found,
        location: hint.location,
        hint,
      }),
    )
    .sort(
      (a: LinkedHint, b: LinkedHint): number =>
        b.wantedBy.length - a.wantedBy.length ||
        STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
        b.unlocks - a.unlocks ||
        a.item.localeCompare(b.item) ||
        a.location.localeCompare(b.location),
    );
}
