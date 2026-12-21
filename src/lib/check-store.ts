import type { Client } from "archipelago.js";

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

export type CheckStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly Check[];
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

function createCheckStore(client: Client): CheckStore {
  const listeners: Set<() => void> = new Set<() => void>();
  let snapshot: readonly Check[] = readChecks(client);
  client.room.on("locationsChecked", (): void => {
    snapshot = readChecks(client);
    for (const listener of listeners) listener();
  });
  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): readonly Check[] => snapshot,
  };
}

const stores: WeakMap<Client, CheckStore> = new WeakMap<Client, CheckStore>();

/** Every check of a connected client's own player. */
export function getCheckStore(client: Client): CheckStore {
  let store: CheckStore | undefined = stores.get(client);
  if (!store) {
    store = createCheckStore(client);
    stores.set(client, store);
  }
  return store;
}
