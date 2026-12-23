import type { PlayerGoal } from "@api/contract";
import { Text, type MantineSize } from "@mantine/core";
import type { ReactElement } from "react";

type PlayerGoalTextProps = {
  /** Null when the game doesn't tell. */
  goal: PlayerGoal | null;
  size?: MantineSize;
  /** What comes before it, where nothing else says what this is. */
  label?: string;
};

const UNKNOWN: string =
  "The game was made without a spoiler log, which is where the goals come from.";
const NO_SETTING: string =
  "No setting of this game chooses the goal. It is probably the usual ending.";

function describe({ goal, related }: PlayerGoal): string | undefined {
  const lines: string[] = related.map(
    ({ name, value }): string => `${name}: ${value}`,
  );
  if (goal === null) lines.unshift(NO_SETTING);
  return lines.length > 0 ? lines.join("\n") : undefined;
}

/** What a player has to do to win, with the settings around it on hover. */
export function PlayerGoalText({
  goal,
  size = "sm",
  label = "",
}: PlayerGoalTextProps): ReactElement {
  const text: string | null = goal?.goal ?? null;
  const more: number = goal?.related.length ?? 0;
  return (
    <Text
      size={size}
      title={goal === null ? UNKNOWN : describe(goal)}
      style={{ overflowWrap: "anywhere" }}
      {...((text === null || label !== "") && { c: "dimmed" })}
    >
      {label}
      {text ?? (goal === null ? "Unknown" : "No setting for it")}
      {more > 0 && (
        <Text span inherit c="dimmed">
          {" "}
          (+{more})
        </Text>
      )}
    </Text>
  );
}
