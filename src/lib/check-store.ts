import type { Client } from "archipelago.js";

import { createClientStore, type ClientStore } from "@/lib/client-store";
import type { HintId } from "@/lib/hint-store";

/** "left" doesn't mean reachable: without a hint, that isn't known. */
export type CheckState = "left" | "blocked" | "done";

/** A location in the connected player's world. */
export type Check = {
  /** The same as the id of a hint for this location. */
  id: HintId;
  location: string;
  done: boolean;
};

function readChecks(client: Client): Check[] {
  const { slot, game } = client.players.self;
  const missing: Set<number> = new Set<number>(client.room.missingLocations);
  // The server can report a location as checked more than once.
  return [...new Set<number>(client.room.allLocations)]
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

/** Every check of a connected client's own player. */
export const getCheckStore: (client: Client) => ClientStore<readonly Check[]> =
  createClientStore<readonly Check[]>(
    readChecks,
    (client: Client, onChange: () => void): void => {
      client.room.on("locationsChecked", onChange);
    },
  );
