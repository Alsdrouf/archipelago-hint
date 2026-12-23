import type { Client, Item, MessageNode, Player } from "archipelago.js";

import { playerColor } from "@/lib/player-colors";

const MAX_MESSAGES: number = 500;

export type FeedCategory = "item" | "hint" | "chat" | "other";

/** What a piece of a message refers to, which decides how it is styled. */
export type FeedPartKind =
  | "text"
  | "player"
  | "progression"
  | "useful"
  | "trap"
  | "filler"
  /** When nothing tells how important it is. */
  | "item"
  | "location"
  | "entrance";

export type FeedPart =
  | { kind: Exclude<FeedPartKind, "player">; text: string }
  | {
      kind: "player";
      text: string;
      color: string;
      isSelf: boolean;
      slot: number;
    };

/** What a click on a message shows. */
export type FeedTarget =
  | { type: "item"; item: Item; found: boolean }
  /** A check of the player that nobody did yet. */
  | { type: "location"; name: string };

export type FeedMessage = {
  id: number;
  receivedAt: Date;
  category: FeedCategory;
  parts: readonly FeedPart[];
  target: FeedTarget | null;
};

/** The room's messages, in the shape React's `useSyncExternalStore` expects. */
export type ServerFeed = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly FeedMessage[];
};

export type ItemKind = Extract<
  FeedPartKind,
  "progression" | "useful" | "trap" | "filler"
>;

export function itemKind(
  item: Pick<Item, "progression" | "trap" | "useful">,
): ItemKind {
  if (item.progression) return "progression";
  if (item.trap) return "trap";
  if (item.useful) return "useful";
  return "filler";
}

/** A player's name in their own colour, noting whether it is you. */
export function playerPart(
  player: Pick<Player, "slot">,
  self: Pick<Player, "slot">,
  text: string,
): FeedPart {
  return {
    kind: "player",
    text,
    color: playerColor(player),
    isSelf: player.slot === self.slot,
    slot: player.slot,
  };
}

/**
 * Chat, joins and similar arrive as plain text that starts with the player's
 * name, so split the name off to style it like any other.
 */
function splitLeadingName(
  parts: FeedPart[],
  player: Player,
  self: Player,
): FeedPart[] {
  const [first, ...rest]: (FeedPart | undefined)[] = parts;
  if (first?.kind !== "text") return parts;
  const name: string | undefined = [player.alias, player.name].find(
    (candidate: string): boolean =>
      candidate !== "" && first.text.startsWith(candidate),
  );
  if (name === undefined) return parts;
  return [
    playerPart(player, self, name),
    { kind: "text", text: first.text.slice(name.length) },
    ...rest.filter((part: FeedPart | undefined): part is FeedPart => !!part),
  ];
}

export function toFeedPart(node: MessageNode, client: Client): FeedPart {
  switch (node.type) {
    case "item":
      return { kind: itemKind(node.item), text: node.text };
    case "player":
      return playerPart(node.player, client.players.self, node.text);
    case "location":
    case "entrance":
      return { kind: node.type, text: node.text };
    case "color":
    case "text":
      return { kind: "text", text: node.text };
  }
}

const MISSING: string = "Missing: ";

/** The answer to !missing is plain text. Null when this isn't a line of it. */
function findMissing(
  parts: readonly FeedPart[],
  client: Client,
): string | null {
  const [first]: readonly (FeedPart | undefined)[] = parts;
  if (parts.length !== 1 || !first?.text.startsWith(MISSING)) return null;
  const name: string = first.text.slice(MISSING.length);
  const { game } = client.players.self;
  return client.package.findPackage(game)?.locationTable[name] === undefined
    ? null
    : name;
}

/** Starts recording messages. Call before logging in, so none are missed. */
export function createServerFeed(client: Client): ServerFeed {
  const listeners: Set<() => void> = new Set<() => void>();
  let messages: readonly FeedMessage[] = [];
  let nextId: number = 0;

  // archipelago.js emits a specific event for each message, then "message".
  let category: FeedCategory = "other";
  let subject: Player | null = null;
  let target: FeedTarget | null = null;
  const categorize =
    (next: FeedCategory): (() => void) =>
    (): void => {
      category = next;
    };

  const setSubject = (_text: string, player: Player): void => {
    subject = player;
  };

  client.messages
    .on("chat", setSubject)
    .on("connected", setSubject)
    .on("disconnected", setSubject)
    .on("tagsUpdated", setSubject)
    .on("goaled", setSubject)
    .on("released", setSubject)
    .on("collected", setSubject)
    .on("itemSent", (_text: string, item: Item): void => {
      category = "item";
      target = { type: "item", item, found: true };
    })
    .on("itemCheated", categorize("item"))
    .on("itemHinted", (_text: string, item: Item, found: boolean): void => {
      category = "hint";
      target = { type: "item", item, found };
    })
    .on("chat", categorize("chat"))
    .on("serverChat", categorize("chat"))
    .on("message", (_text: string, nodes: MessageNode[]): void => {
      let parts: FeedPart[] = nodes.map((node: MessageNode): FeedPart =>
        toFeedPart(node, client),
      );
      const missing: string | null = subject
        ? null
        : findMissing(parts, client);
      if (missing !== null) {
        target = { type: "location", name: missing };
        parts = [
          { kind: "text", text: MISSING },
          { kind: "location", text: missing },
        ];
      }
      const message: FeedMessage = {
        id: nextId++,
        receivedAt: new Date(),
        category,
        parts: subject
          ? splitLeadingName(parts, subject, client.players.self)
          : parts,
        target,
      };
      category = "other";
      subject = null;
      target = null;
      messages = [...messages, message].slice(-MAX_MESSAGES);
      for (const listener of listeners) listener();
    });

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): readonly FeedMessage[] => messages,
  };
}
