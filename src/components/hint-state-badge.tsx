import { Badge } from "@mantine/core";
import type { ReactElement } from "react";

import type { CheckState } from "@/lib/check-store";
import type { HintState } from "@/lib/hint-links";

type State = HintState | CheckState | "reachable";

export const STATES: Record<State, { label: string; color: string }> = {
  open: { label: "Open", color: "blue" },
  blocked: { label: "Blocked", color: "red" },
  found: { label: "Found", color: "gray" },
  left: { label: "Left", color: "blue" },
  reachable: { label: "Reachable", color: "green" },
  done: { label: "Done", color: "gray" },
};

export function HintStateBadge({ state }: { state: State }): ReactElement {
  const { label, color } = STATES[state];
  return (
    <Badge color={color} variant="light" size="sm" flex="none">
      {label}
    </Badge>
  );
}
