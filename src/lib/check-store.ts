import type { Client } from "archipelago.js";

import { createClientStore, type ClientStore } from "@/lib/client-store";
import type { HintId } from "@/lib/hint-store";

/** "left" doesn't mean reachable: without a hint, that isn't known. */
export type CheckState = "left" | "blocked" | "done";

/** A location in the world of a player. */
export type Check = {
  /** The same as the id of a hint for this location. */
  id: HintId;
  location: string;
  done: boolean;
};

/** The checks of a player, by name. */
export function toChecks(
  client: Client,
  slot: number,
  locations: readonly number[],
  missing: ReadonlySet<number>,
): Check[] {
  const game: string = client.players.slots[slot]?.game ?? "";
  // The server can report a location as checked more than once.
  return [...new Set<number>(locations)]
    .map((location: number): Check => ({
      id: `${String(slot)}:${String(location)}`,
      location: client.package.lookupLocationName(game, location),
      done: !missing.has(location),
    }))
    .sort((a: Check, b: Check): number =>
      // Puts "Ante 2" before "Ante 10".
      a.location.localeCompare(b.location, undefined, { numeric: true }),
    );
}

function readChecks(client: Client): Check[] {
  return toChecks(
    client,
    client.players.self.slot,
    client.room.allLocations,
    new Set<number>(client.room.missingLocations),
  );
}

/** Every check of a connected client's own player. */
export const getCheckStore: (client: Client) => ClientStore<readonly Check[]> =
  createClientStore<readonly Check[]>(
    readChecks,
    (client: Client, onChange: () => void): void => {
      client.room.on("locationsChecked", onChange);
    },
  );
