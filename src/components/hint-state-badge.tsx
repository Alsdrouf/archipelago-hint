import { Badge } from "@mantine/core";
import type { ReactElement } from "react";

import type { HintState } from "@/lib/hint-links";

export const STATES: Record<HintState, { label: string; color: string }> = {
  open: { label: "Open", color: "blue" },
  blocked: { label: "Blocked", color: "red" },
  found: { label: "Found", color: "gray" },
};

export function HintStateBadge({ state }: { state: HintState }): ReactElement {
  const { label, color } = STATES[state];
  return (
    <Badge color={color} variant="light" size="sm" flex="none">
      {label}
    </Badge>
  );
}
