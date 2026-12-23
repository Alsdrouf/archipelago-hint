import {
  playerPart,
  type FeedPart,
  type FeedPartKind,
} from "@/lib/server-feed";

/** How important a line is. "routine" is what a room always prints. */
export type LineLevel = "error" | "warning" | "routine" | "normal";

export type ConsoleLine = { level: LineLevel; parts: readonly FeedPart[] };

export type ConsolePlayer = { slot: number; name: string };

const LEVELS: readonly (readonly [level: LineLevel, pattern: RegExp])[] = [
  [
    "error",
    /^(Traceback |\s+File "|[\w.]*(Error|Exception)\b|Exception |Failed to )|refused due to/,
  ],
  [
    "warning",
    /^(Could not find|Couldn't|Can't|Unrecognized|No hints found|Nothing found|Saving failed|Saving is disabled|No save data)|\bwarning\b|didn't match|did you mean/i,
  ],
  [
    "routine",
    /^(Archipelago \(|running Python|Loading embedded|Hosting game|server listening|server clos|connection (open|closed|rejected)|Game saved|Shutting down)/,
  ],
];

type Sentence = {
  pattern: RegExp;
  /** What each group of the pattern is. The groups are the whole line. */
  kinds: readonly FeedPartKind[];
};

/** Names can have characters that mean something in a pattern. */
const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The lines of which MultiServer.py says what is what. */
function createSentences(name: string): readonly Sentence[] {
  return [
    {
      pattern: new RegExp(
        `^(\\(Team #\\d+\\) )(${name})( sent )(.+)( to )(${name})( \\()(.+)(\\))$`,
      ),
      kinds: [
        "text",
        "player",
        "text",
        "item",
        "text",
        "player",
        "text",
        "location",
        "text",
      ],
    },
    {
      pattern: new RegExp(
        `^(.*\\[Hint\\]: )(${name})('s )(.+)( is at )(.+)( in )(${name})('s World)(?:( at )(.+))?(\\. \\([\\w ]+\\))$`,
      ),
      kinds: [
        "text",
        "player",
        "text",
        "item",
        "text",
        "location",
        "text",
        "player",
        "text",
        "text",
        "entrance",
        "text",
      ],
    },
    {
      pattern: new RegExp(
        `^(.*Cheat console: sending ")(.+)(" to )(${name})(.*)$`,
      ),
      kinds: ["text", "item", "text", "player", "text"],
    },
  ];
}

/** Finds out what the lines of a room's console are about, from their text alone. */
export function createLineReader(
  players: readonly ConsolePlayer[],
): (text: string) => ConsoleLine {
  const parts: Map<string, FeedPart> = new Map<string, FeedPart>(
    players.map((player: ConsolePlayer): [string, FeedPart] => [
      player.name,
      // The console belongs to none of them.
      playerPart(player, { slot: 0 }, player.name),
    ]),
  );
  // Longer ones first, as a name can be the start of another one.
  const names: string = [...parts.keys()]
    .filter((name: string): boolean => name !== "")
    .sort((a: string, b: string): number => b.length - a.length)
    .map(escape)
    .join("|");
  const sentences: readonly Sentence[] =
    names === "" ? [] : createSentences(names);
  // Not as a part of another word.
  const anyName: RegExp | null =
    names === ""
      ? null
      : new RegExp(`(?<![\\p{L}\\p{N}_])(${names})(?![\\p{L}\\p{N}_])`, "u");

  const toPart = (kind: FeedPartKind, text: string): FeedPart =>
    kind === "player"
      ? (parts.get(text) ?? { kind: "text", text })
      : { kind, text };

  function split(text: string): readonly FeedPart[] {
    for (const { pattern, kinds } of sentences) {
      const groups: (string | undefined)[] | undefined = pattern
        .exec(text)
        ?.slice(1);
      if (!groups) continue;
      return groups.flatMap(
        (group: string | undefined, index: number): FeedPart[] =>
          group ? [toPart(kinds[index] ?? "text", group)] : [],
      );
    }
    if (anyName === null) return [toPart("text", text)];
    // With a group in the pattern, every second one is a name.
    return text
      .split(anyName)
      .map((part: string, index: number): FeedPart =>
        toPart(index % 2 === 1 ? "player" : "text", part),
      );
  }

  return (text: string): ConsoleLine => {
    const level: LineLevel =
      LEVELS.find(([, pattern]): boolean => pattern.test(text))?.[0] ??
      "normal";
    return {
      level,
      parts: level === "normal" ? split(text) : [toPart("text", text)],
    };
  };
}
