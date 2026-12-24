"use client";

import { Group, Text } from "@mantine/core";
import type { Client } from "archipelago.js";
import { memo, type ReactElement } from "react";

import { LinkedPart } from "@/components/linked-part";
import type { FeedMessage, FeedPart, FeedTarget } from "@/lib/server-feed";

const timeFormat: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

type FeedLineProps = {
  client: Client;
  message: FeedMessage;
  /** Null for rooms that this website doesn't host. */
  roomId: string | null;
  onOpen: (target: FeedTarget) => void;
};

function Line({
  client,
  message: { receivedAt, parts, target },
  roomId,
  onOpen,
}: FeedLineProps): ReactElement {
  const gameOf = (slot: number): string | undefined =>
    client.players.slots[slot]?.game;
  return (
    <Group gap="sm" wrap="nowrap" align="baseline">
      <Text
        component="time"
        dateTime={receivedAt.toISOString()}
        size="xs"
        c="dimmed"
        flex="none"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {timeFormat.format(receivedAt)}
      </Text>
      <Text
        // Not a paragraph, as the pop-ups of players are in it.
        component="div"
        size="sm"
        miw={0}
        style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
      >
        {parts.map((part: FeedPart, index: number): ReactElement => (
          <LinkedPart
            key={index}
            part={part}
            roomId={roomId}
            gameOf={gameOf}
            onOpen={target === null ? null : (): void => onOpen(target)}
          />
        ))}
      </Text>
    </Group>
  );
}

/**
 * A message whose items, checks and players open their window. Kept as it is when
 * others arrive, as there can be hundreds.
 */
export const FeedLine = memo(Line);
