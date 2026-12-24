"use client";

import type { Client } from "archipelago.js";
import { useMemo, useState, type ReactElement } from "react";

import { AskHintModal } from "@/components/ask-hint-modal";
import { HintNeedsModal } from "@/components/hint-needs-modal";
import { itemToHint, type HintId, type RoomHint } from "@/lib/hint-store";
import type { FeedTarget } from "@/lib/server-feed";
import { useLinkedHints, type LinkedHints } from "@/lib/use-linked-hints";

type FeedDetailsProps = {
  client: Client;
  target: FeedTarget;
  onClose: () => void;
};

/** Something in a location with its links, whether it was hinted or not. */
export function HintDetails({
  client,
  hint,
  self = client.players.self,
  onClose,
}: {
  client: Client;
  /** The same one each time, as the links are found again when it changes. */
  hint: RoomHint;
  /** Who looks at it, when that isn't the connected player. */
  self?: { slot: number };
  onClose: () => void;
}): ReactElement {
  const room: LinkedHints = useLinkedHints(client);
  /** Another one that was opened from the small map. */
  const [pickedId, setPickedId] = useState<HintId | null>(null);
  return (
    <HintNeedsModal
      client={client}
      hintId={pickedId ?? hint.id}
      extra={hint}
      room={room}
      self={self}
      onPick={setPickedId}
      onClose={onClose}
    />
  );
}

function ItemDetails({
  client,
  target: { item, found },
  onClose,
}: FeedDetailsProps & {
  target: Extract<FeedTarget, { type: "item" }>;
}): ReactElement {
  const hint: RoomHint = useMemo(
    (): RoomHint => itemToHint(client, item, found),
    [client, item, found],
  );
  return <HintDetails client={client} hint={hint} onClose={onClose} />;
}

/** What a click in the feed opens, the same as in the lists. */
export function FeedDetails({
  client,
  target,
  onClose,
}: FeedDetailsProps): ReactElement {
  return target.type === "item" ? (
    <ItemDetails client={client} target={target} onClose={onClose} />
  ) : (
    <AskHintModal
      client={client}
      request={{
        source: "items",
        names: { items: "", locations: target.name },
      }}
      onClose={onClose}
    />
  );
}
