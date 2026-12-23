"use client";

import { Group, Text, UnstyledButton } from "@mantine/core";
import type { Client } from "archipelago.js";
import { memo, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import classes from "@/components/feed-line.module.css";
import { PlayerFiles } from "@/components/player-files";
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
  function renderPart(part: FeedPart, index: number): ReactElement {
    const content: ReactElement = <ColoredPart key={index} {...part} />;
    if (part.kind === "text" || part.kind === "entrance") return content;
    if (part.kind === "player") {
      const player = client.players.slots[part.slot];
      // Slot 0 is the server.
      if (roomId === null || !player) return content;
      return (
        <PlayerFiles
          key={index}
          roomId={roomId}
          slot={part.slot}
          name={part.text}
          game={player.game}
          isQuiet
        >
          {content}
        </PlayerFiles>
      );
    }
    if (target === null) return content;
    return (
      <UnstyledButton
        key={index}
        className={classes.link}
        fz="inherit"
        lh="inherit"
        aria-label={`Details of ${part.text}`}
        aria-haspopup="dialog"
        onClick={(): void => onOpen(target)}
      >
        {content}
      </UnstyledButton>
    );
  }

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
        {parts.map(renderPart)}
      </Text>
    </Group>
  );
}

/**
 * A message whose items, checks and players open their window. Kept as it is when
 * others arrive, as there can be hundreds.
 */
export const FeedLine = memo(Line);
