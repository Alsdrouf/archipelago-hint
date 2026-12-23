import type { Client, Item } from "archipelago.js";

import { createClientStore, type ClientStore } from "@/lib/client-store";
import {
  toHintPlayer,
  type HintId,
  type HintPlayer,
  type RoomHint,
} from "@/lib/hint-store";
import { itemKind, type ItemKind } from "@/lib/server-feed";

export type ReceivedItem = {
  /** Its place in the order of arrival, starting at 1. */
  number: number;
  item: string;
  /** The server doesn't tell for items that were not in a location. */
  kind: ItemKind | undefined;
  /** Who found it. Undefined when it came from the server itself. */
  sender: HintPlayer | undefined;
  location: string;
  /**
   * The same as the id of a hint for its location. Null when it wasn't in a
   * location.
   */
  hintId: HintId | null;
};

/** Ids that the server uses in place of a location. */
const SPECIAL_LOCATIONS: ReadonlyMap<number, string> = new Map<number, string>([
  [-1, "Given by a command"],
  [-2, "Starting item"],
]);

function readItems(client: Client): readonly ReceivedItem[] {
  return client.items.received.map(
    (item: Item, index: number): ReceivedItem => {
      const special: string | undefined = SPECIAL_LOCATIONS.get(
        item.locationId,
      );
      return {
        number: index + 1,
        item: item.name,
        kind:
          special !== undefined && item.flags === 0
            ? undefined
            : itemKind(item),
        sender:
          item.sender.slot === 0
            ? undefined
            : toHintPlayer(client, item.sender.slot),
        location: special ?? item.locationName,
        hintId:
          special === undefined && item.sender.slot !== 0
            ? `${String(item.sender.slot)}:${String(item.locationId)}`
            : null,
      };
    },
  );
}

/** A received item as a found hint, whether it was hinted or not. */
export function toFoundHint(
  { hintId, item, kind = "filler", sender, location }: ReceivedItem,
  receiver: HintPlayer,
): RoomHint | null {
  if (hintId === null || !sender) return null;
  return {
    id: hintId,
    item,
    kind,
    receiver,
    finder: sender,
    location,
    entrance: "",
    found: true,
    wantedBy: [],
  };
}

/** Every item that a connected client's own player received, oldest first. */
export const getItemStore: (
  client: Client,
) => ClientStore<readonly ReceivedItem[]> = createClientStore<
  readonly ReceivedItem[]
>(readItems, (client: Client, onChange: () => void): void => {
  client.items.on("itemsReceived", onChange);
});
