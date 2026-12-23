import { Text } from "@mantine/core";
import type { ReactElement } from "react";

import type { FeedPart, FeedPartKind } from "@/lib/server-feed";

/**
 * Follows the colours of the official Archipelago clients where it can. When
 * adding one, keep it apart from the player colours in player-colors.ts.
 */
export const PART_STYLES: Record<
  Exclude<FeedPartKind, "text" | "player">,
  { color: string; title: string }
> = {
  progression: { color: "var(--mantine-color-grape-text)", title: "Progression item" },
  useful: { color: "var(--mantine-color-indigo-text)", title: "Useful item" },
  trap: { color: "var(--mantine-color-red-text)", title: "Trap" },
  filler: { color: "var(--mantine-color-cyan-text)", title: "Filler item" },
  item: { color: "var(--mantine-color-cyan-text)", title: "Item" },
  location: { color: "var(--mantine-color-green-text)", title: "Location" },
  entrance: { color: "var(--mantine-color-blue-text)", title: "Entrance" },
};

/** Text coloured by what it refers to, the same way everywhere in the app. */
export function ColoredPart(part: FeedPart): ReactElement {
  if (part.kind === "text") return <>{part.text}</>;
  const { color, title }: { color: string; title: string } =
    part.kind === "player"
      ? { color: part.color, title: part.isSelf ? "You" : "Player" }
      : PART_STYLES[part.kind];
  const isSelf: boolean = part.kind === "player" && part.isSelf;
  return (
    <Text
      span
      inherit
      fw={isSelf ? 700 : 500}
      c={color}
      title={title}
    >
      {part.text}
    </Text>
  );
}
