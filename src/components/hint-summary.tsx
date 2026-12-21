import type { ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import type { RoomHint } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";

type HintSummaryProps = { hint: RoomHint; self: { slot: number } };

/** Says in one sentence what a hint is for and where it is. */
export function HintSummary({ hint, self }: HintSummaryProps): ReactElement {
  return (
    <>
      <ColoredPart kind={hint.kind} text={hint.item} /> for{" "}
      <ColoredPart {...playerPart(hint.receiver, self, hint.receiver.name)} />{" "}
      is at <ColoredPart kind="location" text={hint.location} /> in{" "}
      <ColoredPart {...playerPart(hint.finder, self, hint.finder.name)} />
      &apos;s world.
    </>
  );
}
