import type { RoomState } from "@api/contract";
import { Badge, Tooltip } from "@mantine/core";
import type { ReactElement } from "react";

type Look = { label: string; color: string; explanation: string };

const LOOKS: Record<RoomState, Look> = {
  lobby: {
    label: "Lobby",
    color: "yellow",
    explanation: "Players can add their games.",
  },
  generating: {
    label: "Making the game",
    color: "yellow",
    explanation: "It opens by itself when it is done.",
  },
  running: {
    label: "Running",
    color: "green",
    explanation: "Players can connect.",
  },
  sleeping: {
    label: "Asleep",
    color: "blue",
    explanation: "It wakes up by itself when someone connects.",
  },
  stopped: {
    label: "Stopped",
    color: "gray",
    explanation: "Someone who manages it has to start it.",
  },
  crashed: {
    label: "Crashed",
    color: "red",
    explanation: "It ended by itself. Its console says why.",
  },
};

export function RoomStateBadge({ state }: { state: RoomState }): ReactElement {
  const { label, color, explanation }: Look = LOOKS[state];
  return (
    <Tooltip label={explanation}>
      <Badge color={color} variant="light">
        {label}
      </Badge>
    </Tooltip>
  );
}
