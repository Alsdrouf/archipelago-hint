import { searchNames, type Suggestion } from "@/lib/commands";

type Argument =
  | "player"
  | "item"
  | "location"
  | "option"
  | "value"
  /** One word that can't be suggested, such as a number. */
  | "word";

type ConsoleCommand = {
  name: string;
  description: string;
  takes?: readonly Argument[];
  /** Takes the rest of the line as it is, so quotes would be part of the name. */
  isRaw?: boolean;
};

export type CommandPlayer = { name: string; game: string };

export type GameNames = {
  items: readonly string[];
  locations: readonly string[];
};

/** Without "/exit", as the room's Stop button does that and makes a backup. */
const COMMANDS: readonly ConsoleCommand[] = [
  { name: "/help", description: "List all commands" },
  { name: "/players", description: "List players" },
  {
    name: "/status",
    description: "Show everyone's progress, or who uses a tag",
    takes: ["word"],
  },
  {
    name: "/hint",
    description: "Tell where an item of a player is",
    takes: ["player", "item"],
  },
  {
    name: "/hint_location",
    description: "Tell what a location of a player holds",
    takes: ["player", "location"],
  },
  {
    name: "/free_hint",
    description: "Let a player ask for one hint more",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/send",
    description: "Give a player an item",
    takes: ["player", "item"],
  },
  {
    name: "/send_multiple",
    description: "Give a player an item several times: number, player, item",
    takes: ["word", "player", "item"],
  },
  {
    name: "/send_location",
    description: "Do a check of a player",
    takes: ["player", "location"],
  },
  {
    name: "/goal",
    description: "Show what everyone, or one player, has to do to win",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/collect",
    description: "Give a player all their remaining items",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/release",
    description: "Send out all items left in a player's world",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/allow_release",
    description: "Let a player use !release at any time",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/forbid_release",
    description: "Make a player follow the room's rules for !release",
    takes: ["player"],
    isRaw: true,
  },
  {
    name: "/alias",
    description: "Change a player's display name: player, new name",
    takes: ["player", "word"],
    isRaw: true,
  },
  {
    name: "/countdown",
    description: "Start a countdown, in seconds",
    takes: ["word"],
  },
  { name: "/options", description: "Show the options, with the passwords" },
  {
    name: "/option",
    description:
      "Change an option. A restart brings back those of the Settings tab",
    takes: ["option", "value"],
  },
  { name: "/save", description: "Save the progress now" },
  { name: "/datastore", description: "List what clients store in the room" },
  { name: "/license", description: "Show the software licence" },
];

const RELEASE_MODES: readonly string[] = [
  "auto",
  "auto_enabled",
  "disabled",
  "enabled",
  "goal",
];

/** The options of `/option`, with their values if there are only a few. */
const OPTIONS: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ["hint_cost", []],
  ["location_check_points", []],
  ["release_mode", RELEASE_MODES],
  ["collect_mode", RELEASE_MODES],
  ["remaining_mode", ["disabled", "enabled", "goal"]],
  ["countdown_mode", ["auto", "disabled", "enabled"]],
  ["item_cheat", ["true", "false"]],
  ["password", []],
  ["server_password", []],
  ["compatibility", []],
]);

/** The server splits a line into words like a shell does. */
function quote(text: string): string {
  return /[\s"'\\]/.test(text) ? `"${text.replace(/["\\]/g, "\\$&")}"` : text;
}

type Word = { word: string; rest: string };

/** The first word if it is finished, so if something comes after it. */
function takeWord(text: string): Word | null {
  const [whole, quoted, plain]: (string | undefined)[] =
    /^(?:"((?:[^"\\]|\\.)*)"|(\S+))\s+/.exec(text) ?? [];
  if (whole === undefined) return null;
  return {
    word: quoted?.replace(/\\(.)/g, "$1") ?? plain ?? "",
    rest: text.slice(whole.length),
  };
}

/** Finds a player at the start, also when their name has spaces but no quotes. */
function takePlayer(
  text: string,
  players: readonly CommandPlayer[],
): { player: CommandPlayer; rest: string } | null {
  const first: Word | null = takeWord(text);
  const found: { player: CommandPlayer; rest: string }[] = players.flatMap(
    (player: CommandPlayer): { player: CommandPlayer; rest: string }[] => {
      const name: string = player.name.toLowerCase();
      if (first?.word.toLowerCase() === name)
        return [{ player, rest: first.rest }];
      return text.toLowerCase().startsWith(`${name} `)
        ? [{ player, rest: text.slice(name.length).trimStart() }]
        : [];
    },
  );
  // The longest name, as one can be the start of another.
  return (
    found.sort(
      (a: { rest: string }, b: { rest: string }): number =>
        a.rest.length - b.rest.length,
    )[0] ?? null
  );
}

type Typed = {
  command: ConsoleCommand;
  /** What is typed before the word that is being typed. */
  done: string;
  current: string;
  argument: Argument | null;
  isLast: boolean;
  player: CommandPlayer | null;
  option: string | null;
};

/** Finds out which part of a command is being typed. */
function readCommand(
  text: string,
  players: readonly CommandPlayer[],
): Typed | null {
  const start: Word | null = takeWord(text);
  const command: ConsoleCommand | undefined = COMMANDS.find(
    ({ name }: ConsoleCommand): boolean => name === start?.word.toLowerCase(),
  );
  if (!start || !command) return null;

  const takes: readonly Argument[] = command.takes ?? [];
  const typed: Typed = {
    command,
    done: `${command.name} `,
    current: start.rest,
    argument: null,
    isLast: false,
    player: null,
    option: null,
  };
  for (const [index, argument] of takes.entries()) {
    typed.argument = argument;
    typed.isLast = index === takes.length - 1;
    // The last one can have spaces, so it goes on until the end.
    if (typed.isLast) return typed;
    if (argument === "player") {
      const taken = takePlayer(typed.current, players);
      if (!taken) return typed;
      typed.player = taken.player;
      const { name } = taken.player;
      typed.done += `${command.isRaw ? name : quote(name)} `;
      typed.current = taken.rest;
    } else {
      const taken: Word | null = takeWord(typed.current);
      if (!taken) return typed;
      if (argument === "option") typed.option = taken.word.toLowerCase();
      typed.done += `${quote(taken.word)} `;
      typed.current = taken.rest;
    }
  }
  return typed;
}

/** The game whose names the command that is being typed needs. */
export function getNeededGame(
  text: string,
  players: readonly CommandPlayer[],
): string | null {
  return readCommand(text, players)?.player?.game ?? null;
}

/** Suggests what the server's console knows, for the part that is being typed. */
export function getConsoleSuggestions(
  text: string,
  players: readonly CommandPlayer[],
  /** Of the game from `getNeededGame`. Null while it isn't there. */
  names: GameNames | null,
): Suggestion[] {
  if (!text.startsWith("/")) return [];
  if (!text.includes(" ")) {
    return COMMANDS.filter(({ name }: ConsoleCommand): boolean =>
      name.startsWith(text.toLowerCase()),
    ).map(({ name, description, takes }: ConsoleCommand): Suggestion => ({
      value: takes ? `${name} ` : name,
      label: name,
      description,
    }));
  }

  const typed: Typed | null = readCommand(text, players);
  if (!typed) return [];
  const { command, done, argument, isLast, option }: Typed = typed;
  const needle: string = typed.current.replace(/^"|"$/g, "");
  const suggest = (found: readonly string[]): Suggestion[] =>
    searchNames(found, needle).map((name: string): Suggestion => ({
      value: `${done}${command.isRaw ? name : quote(name)}${isLast ? "" : " "}`,
      label: name,
    }));

  switch (argument) {
    case "player":
      return suggest(
        players.map(({ name }: CommandPlayer): string => name),
      ).map((suggestion: Suggestion): Suggestion => ({
        ...suggestion,
        description:
          players.find(
            ({ name }: CommandPlayer): boolean => name === suggestion.label,
          )?.game ?? "",
      }));
    case "item":
      return suggest(names?.items ?? []);
    case "location":
      return suggest(names?.locations ?? []);
    case "option":
      return suggest([...OPTIONS.keys()]);
    case "value":
      return suggest(OPTIONS.get(option ?? "") ?? []);
    case "word":
    case null:
      return [];
  }
}
