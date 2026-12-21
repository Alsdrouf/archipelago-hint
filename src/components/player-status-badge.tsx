import { Badge } from "@mantine/core";
import type { ReactElement } from "react";

import type { PlayerStatus } from "@/lib/player-status";

const STATUSES: Record<
  PlayerStatus,
  { label: string; color: string; title: string }
> = {
  offline: { label: "Offline", color: "gray", title: "Not connected" },
  connected: {
    label: "Online",
    color: "blue",
    title: "Connected. Not every game reports when it is played.",
  },
  ready: { label: "Ready", color: "yellow", title: "Ready to start" },
  playing: { label: "Playing", color: "green", title: "Playing now" },
  finished: {
    label: "Finished",
    color: "violet",
    title: "Reached their goal. The server no longer tells if they are online.",
  },
};

export function PlayerStatusBadge({
  status,
}: {
  status: PlayerStatus;
}): ReactElement {
  const { label, color, title } = STATUSES[status];
  return (
    <Badge
      color={color}
      variant="light"
      size="sm"
      miw="max-content"
      title={title}
    >
      {label}
    </Badge>
  );
}
