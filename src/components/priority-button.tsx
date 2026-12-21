"use client";

import { ActionIcon, Text } from "@mantine/core";
import type { ReactElement } from "react";

import type { RoomHint } from "@/lib/hint-store";

export function isWantedBy(hint: RoomHint, slot: number): boolean {
  return hint.wantedBy.some(
    (player: { slot: number }): boolean => player.slot === slot,
  );
}

type PriorityButtonProps = {
  hint: RoomHint;
  self: { slot: number };
  onChange: (hint: RoomHint, wanted: boolean) => void;
};

/** Adds or removes this player's own mark. Others keep theirs. */
export function PriorityButton({
  hint,
  self,
  onChange,
}: PriorityButtonProps): ReactElement {
  const wanted: boolean = isWantedBy(hint, self.slot);
  return (
    <ActionIcon
      variant="subtle"
      color="gray"
      size="sm"
      aria-pressed={wanted}
      aria-label={`Priority: ${hint.item} at ${hint.location}`}
      title={wanted ? "Remove your priority" : "Mark as priority"}
      onClick={(): void => onChange(hint, !wanted)}
    >
      <Text span fz="md" lh={1} c={wanted ? "yellow" : "dimmed"}>
        {wanted ? "★" : "☆"}
      </Text>
    </ActionIcon>
  );
}
