import type { Client } from "archipelago.js";

export type ClientStore<T> = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => T;
};

/**
 * Makes a store for something that archipelago.js keeps up to date, with one
 * store per client. `read` is called again each time `listen` reports a change.
 */
export function createClientStore<T>(
  read: (client: Client) => T,
  listen: (client: Client, onChange: () => void) => void,
): (client: Client) => ClientStore<T> {
  const stores: WeakMap<Client, ClientStore<T>> = new WeakMap<
    Client,
    ClientStore<T>
  >();
  return (client: Client): ClientStore<T> => {
    const existing: ClientStore<T> | undefined = stores.get(client);
    if (existing) return existing;
    const listeners: Set<() => void> = new Set<() => void>();
    let snapshot: T = read(client);
    listen(client, (): void => {
      snapshot = read(client);
      for (const listener of listeners) listener();
    });
    const store: ClientStore<T> = {
      subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener);
        return (): void => {
          listeners.delete(listener);
        };
      },
      getSnapshot: (): T => snapshot,
    };
    stores.set(client, store);
    return store;
  };
}
