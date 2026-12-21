import {
  clientStatuses,
  type Client,
  type JSONRecord,
  type JSONSerializable,
} from "archipelago.js";

export type PlayerStatus =
  "offline" | "connected" | "ready" | "playing" | "finished";

/** By slot. A slot is missing while its status isn't known. */
export type PlayerStatuses = ReadonlyMap<number, PlayerStatus>;

export type PlayerStatusStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => PlayerStatuses;
};

function toStatus(value: JSONSerializable | undefined): PlayerStatus | null {
  switch (value) {
    case clientStatuses.disconnected:
      return "offline";
    case clientStatuses.connected:
      return "connected";
    case clientStatuses.ready:
      return "ready";
    case clientStatuses.playing:
      return "playing";
    case clientStatuses.goal:
      return "finished";
    default:
      return null;
  }
}

function createPlayerStatusStore(client: Client): PlayerStatusStore {
  const prefix: string = `_read_client_status_${String(client.players.self.team)}_`;
  const listeners: Set<() => void> = new Set<() => void>();
  let statuses: PlayerStatuses = new Map<number, PlayerStatus>();

  function publish(next: PlayerStatuses): void {
    statuses = next;
    for (const listener of listeners) listener();
  }

  function parse(data: JSONRecord): [number, PlayerStatus][] {
    return Object.entries(data).flatMap(
      ([key, value]: [string, JSONSerializable]): [number, PlayerStatus][] => {
        const status: PlayerStatus | null = toStatus(value);
        return status ? [[Number(key.slice(prefix.length)), status]] : [];
      },
    );
  }

  async function load(): Promise<void> {
    const keys: string[] = Object.entries(client.players.slots)
      // Item link groups are listed as players, but nobody plays them.
      .filter(
        ([, { group_members: members }]: [
          string,
          { group_members: readonly number[] },
        ]): boolean => members.length === 0,
      )
      .map(([slot]: [string, unknown]): string => `${prefix}${slot}`);
    const data: JSONRecord = await client.storage.notify<JSONRecord>(
      keys,
      (key: string, value: JSONSerializable): void =>
        publish(new Map([...statuses, ...parse({ [key]: value })])),
    );
    // An update that arrived while loading is newer than this.
    publish(new Map([...parse(data), ...statuses]));
  }

  // Without an answer, the players are simply shown without a status.
  load().catch((): void => undefined);

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): PlayerStatuses => statuses,
  };
}

const stores: WeakMap<Client, PlayerStatusStore> = new WeakMap<
  Client,
  PlayerStatusStore
>();

/** Who is there in a connected client's room, kept up to date. */
export function getPlayerStatusStore(client: Client): PlayerStatusStore {
  let store: PlayerStatusStore | undefined = stores.get(client);
  if (!store) {
    store = createPlayerStatusStore(client);
    stores.set(client, store);
  }
  return store;
}
