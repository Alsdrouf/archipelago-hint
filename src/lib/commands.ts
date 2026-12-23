import type { Client } from "archipelago.js";

import { getPlayerGoalsStore } from "@/lib/player-goals";

const MAX_SUGGESTIONS: number = 50;

export type NameSource = "items" | "locations";

type Command = {
  name: string;
  description: string;
  /** Whether the command can be followed by text, so a space is added after it. */
  takesText?: boolean;
  /** Which names of the player's own game to suggest after the command. */
  suggests?: NameSource;
  /** Only the rooms that this website hosts have it. */
  isOurs?: boolean;
};

export type Suggestion = {
  /** The full message the suggestion turns the input into. */
  value: string;
  label: string;
  description?: string;
};

const COMMANDS: readonly Command[] = [
  {
    name: "!hint",
    description: "Find an item, or list your hints",
    takesText: true,
    suggests: "items",
  },
  {
    name: "!hint_location",
    description: "See what a location holds",
    takesText: true,
    suggests: "locations",
  },
  {
    name: "!missing",
    description: "List unchecked locations",
    takesText: true,
  },
  { name: "!checked", description: "List checked locations", takesText: true },
  { name: "!remaining", description: "List items you haven't received" },
  { name: "!players", description: "List players" },
  { name: "!status", description: "Show everyone's progress", takesText: true },
  {
    name: "!goal",
    description: "Show what everyone, or one player, has to do to win",
    takesText: true,
    isOurs: true,
  },
  { name: "!alias", description: "Change your display name", takesText: true },
  { name: "!countdown", description: "Start a countdown", takesText: true },
  { name: "!options", description: "Show the server's options" },
  { name: "!release", description: "Send out all items left in your world" },
  { name: "!collect", description: "Receive all your remaining items" },
  {
    name: "!getitem",
    description: "Cheat in an item, if allowed",
    takesText: true,
    suggests: "items",
  },
  {
    name: "!admin",
    description: "Run a server command as admin",
    takesText: true,
  },
  { name: "!help", description: "List all commands" },
  { name: "!license", description: "Show the software licence" },
];

/** Names in the player's own game that a hint can be asked for. */
export function getNames(source: NameSource, client: Client): string[] {
  const game: string = client.players.self.game;
  if (source === "items") {
    return Object.keys(client.package.findPackage(game)?.itemTable ?? {});
  }
  // Checked locations have nothing left to hint.
  return client.room.missingLocations
    .map((id: number): string | undefined =>
      client.package.lookupLocationName(game, id, false),
    )
    .filter((name: string | undefined): name is string => name !== undefined);
}

/** Matches at the start of a name come first, then matches anywhere in it. */
export function searchNames(names: readonly string[], query: string): string[] {
  const needle: string = query.trim().toLowerCase();
  const rank = (name: string): number => {
    const index: number = name.toLowerCase().indexOf(needle);
    return index === -1 ? 2 : Math.min(index, 1);
  };
  return names
    .map((name: string): { name: string; rank: number } => ({
      name,
      rank: rank(name),
    }))
    .filter((match: { rank: number }): boolean => match.rank < 2)
    .sort(
      (
        a: { name: string; rank: number },
        b: { name: string; rank: number },
      ): number => a.rank - b.rank || a.name.localeCompare(b.name),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map((match: { name: string }): string => match.name);
}

/** Suggests commands while one is being typed, then names it can be used with. */
export function getSuggestions(text: string, client: Client): Suggestion[] {
  if (!text.startsWith("!")) return [];

  const space: number = text.indexOf(" ");
  if (space === -1) {
    const isOurs: boolean = getPlayerGoalsStore(client).getSnapshot() !== null;
    return COMMANDS.filter(
      (command: Command): boolean =>
        command.name.startsWith(text.toLowerCase()) &&
        (isOurs || !command.isOurs),
    ).map((command: Command): Suggestion => ({
      value: command.takesText ? `${command.name} ` : command.name,
      label: command.name,
      description: command.description,
    }));
  }

  const typedName: string = text.slice(0, space).toLowerCase();
  const command: Command | undefined = COMMANDS.find(
    (candidate: Command): boolean => candidate.name === typedName,
  );
  if (!command?.suggests) return [];

  return searchNames(
    getNames(command.suggests, client),
    text.slice(space + 1),
  ).map((name: string): Suggestion => ({
    value: `${command.name} ${name}`,
    label: name,
  }));
}

/** Sends chat or a command. The server echoes it back, which adds it to the feed. */
export function sendMessage(client: Client, text: string): void {
  client.socket.send({ cmd: "Say", text: text.trim() });
}

/** The command that asks for a hint about an item or a location. */
export function getHintCommand(source: NameSource, name: string): string {
  return `${source === "items" ? "!hint" : "!hint_location"} ${name}`;
}
