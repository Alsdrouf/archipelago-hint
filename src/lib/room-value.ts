import type { Client, JSONRecord, JSONSerializable } from "archipelago.js";

import type { ClientStore } from "@/lib/client-store";

export function isRecord(
  value: JSONSerializable | undefined,
): value is JSONRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type RoomValue<T> = {
  key: string;
  /**
   * Any server can be connected to, so this can't assume anything about its answer.
   * Null when it isn't what was expected.
   */
  parse: (value: JSONSerializable) => T | null;
  /** Whether the server tells when it changes. */
  changes?: boolean;
};

/**
 * Makes a store for something that only the rooms of this website tell, with one
 * store per client. It stays null in the rooms of others.
 */
export function createRoomValueStore<T>({
  key,
  parse,
  changes = false,
}: RoomValue<T>): (client: Client) => ClientStore<T | null> {
  const stores: WeakMap<Client, ClientStore<T | null>> = new WeakMap<
    Client,
    ClientStore<T | null>
  >();
  return (client: Client): ClientStore<T | null> => {
    const existing: ClientStore<T | null> | undefined = stores.get(client);
    if (existing) return existing;
    const listeners: Set<() => void> = new Set<() => void>();
    let snapshot: T | null = null;
    function publish(value: JSONSerializable | undefined): void {
      const next: T | null = value === undefined ? null : parse(value);
      if (next === null) return;
      snapshot = next;
      for (const listener of listeners) listener();
    }
    async function load(): Promise<void> {
      if (!changes) {
        publish(await client.storage.fetch<JSONSerializable>(key));
        return;
      }
      const data: JSONRecord = await client.storage.notify<JSONRecord>(
        [key],
        (_: string, value: JSONSerializable): void => publish(value),
      );
      publish(data[key]);
    }
    // Without an answer, it is simply not shown.
    load().catch((): void => undefined);
    const store: ClientStore<T | null> = {
      subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener);
        return (): void => {
          listeners.delete(listener);
        };
      },
      getSnapshot: (): T | null => snapshot,
    };
    stores.set(client, store);
    return store;
  };
}
