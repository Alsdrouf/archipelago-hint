import type {
  Client,
  Item,
  JSONRecord,
  JSONSerializable,
  Player,
} from "archipelago.js";

import { sendMessage } from "@/lib/commands";

export type PlayerProgress = {
  checked: number;
  total: number;
  /** False when checks made while nobody used this app may be missing. */
  exact: boolean;
};

/** By slot. A slot is missing while its progress isn't known. */
export type RoomProgress = ReadonlyMap<number, PlayerProgress>;

export type PlayerProgressStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => RoomProgress;
  /** Asks the server for everyone's progress. The whole room sees the command. */
  refresh: () => void;
};

/** Many checks can come at once, such as on a release, so save them together. */
const SAVE_DELAY_MS: number = 2_000;

/** A line of the answer to !status, such as "Bob has 1 connection. (12/40)". */
const STATUS_LINE: RegExp = /^(.*) has \d+ connections?\b.*\((\d+)\/(\d+)\)$/;

function isCount(value: JSONSerializable | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Rounds down, so that 100% always means that nothing is left. */
export function toPercentage({ checked, total }: PlayerProgress): number {
  return total > 0 ? Math.floor((checked / total) * 100) : 100;
}

/**
 * Servers only tell a client about its own checks, and about everyone's in the
 * answer to !status. From there on, each check is announced as an item being
 * sent, so they can be counted. The counts are shared through the room's
 * storage. They only ever go up, so the highest one is the most recent.
 */
function createPlayerProgressStore(client: Client): PlayerProgressStore {
  const { team, slot: selfSlot } = client.players.self;
  const totalsKey: string = `archipelago-hint:totals:${String(team)}`;
  const checksPrefix: string = `archipelago-hint:checks:${String(team)}:`;
  const players: Player[] = (client.players.teams[team] ?? []).filter(
    ({ slot }: Player): boolean =>
      slot !== 0 && client.players.slots[slot]?.group_members.length === 0,
  );
  const ownTotal: number = new Set<number>(client.room.allLocations).size;

  const listeners: Set<() => void> = new Set<() => void>();
  const checks: Map<number, number> = new Map<number, number>();
  const totals: Map<number, number> = new Map<number, number>();
  const exact: Set<number> = new Set<number>();
  const saved: Map<number, number> = new Map<number, number>();
  let snapshot: RoomProgress = new Map<number, PlayerProgress>();
  let isLoaded: boolean = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  function publish(): void {
    const next: Map<number, PlayerProgress> = new Map<number, PlayerProgress>();
    for (const [slot, checked] of checks) {
      const total: number | undefined = totals.get(slot);
      if (total === undefined) continue;
      next.set(slot, {
        checked: Math.min(checked, total),
        total,
        exact: exact.has(slot),
      });
    }
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function save(): void {
    saveTimer = undefined;
    if (!client.authenticated) return;
    for (const [slot, checked] of checks) {
      if (checked <= (saved.get(slot) ?? -1)) continue;
      saved.set(slot, checked);
      void client.storage
        .prepare<number>(`${checksPrefix}${String(slot)}`, 0)
        .max(checked)
        .commit();
    }
  }

  /** Waits for the saved counts, to not send what is already there. */
  function saveSoon(): void {
    if (isLoaded) saveTimer ??= setTimeout(save, SAVE_DELAY_MS);
  }

  function saveTotals(): void {
    void client.storage
      .prepare<JSONRecord>(totalsKey, {})
      .update(
        Object.fromEntries(
          [...totals].map(
            ([slot, total]: [number, number]): [string, number] => [
              String(slot),
              total,
            ],
          ),
        ),
      )
      .commit();
  }

  function readOwn(): void {
    totals.set(selfSlot, ownTotal);
    checks.set(selfSlot, ownTotal - client.room.missingLocations.length);
    exact.add(selfSlot);
  }

  /** Other clients can write to shared storage, so nothing about it is assumed. */
  function readShared(key: string, value: JSONSerializable | undefined): void {
    if (key === totalsKey) {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return;
      }
      for (const { slot } of players) {
        const total: JSONSerializable | undefined = value[String(slot)];
        if (isCount(total) && !exact.has(slot)) totals.set(slot, total);
      }
      return;
    }
    if (!isCount(value)) return;
    const slot: number = Number(key.slice(checksPrefix.length));
    saved.set(slot, Math.max(value, saved.get(slot) ?? 0));
    // What this client counted from the server's own answer is always right.
    if (!exact.has(slot)) {
      checks.set(slot, Math.max(value, checks.get(slot) ?? 0));
    }
  }

  function readStatusAnswer(text: string): void {
    if (!text.startsWith("Player Status on team ")) return;
    for (const line of text.split("\n")) {
      const [, name, checked, total]: (string | undefined)[] =
        STATUS_LINE.exec(line) ?? [];
      const player: Player | undefined = players.find(
        (candidate: Player): boolean =>
          candidate.alias === name || candidate.name === name,
      );
      if (!player || player.slot === selfSlot) continue;
      checks.set(player.slot, Number(checked));
      totals.set(player.slot, Number(total));
      exact.add(player.slot);
    }
    publish();
    saveTotals();
    saveSoon();
  }

  client.messages
    .on("message", readStatusAnswer)
    .on("itemSent", (_text: string, item: Item): void => {
      const { slot } = item.sender;
      const checked: number | undefined = checks.get(slot);
      // The server reports this player's own checks separately.
      if (slot === selfSlot || checked === undefined) return;
      checks.set(slot, checked + 1);
      publish();
      saveSoon();
    });
  client.room.on("locationsChecked", (): void => {
    readOwn();
    publish();
    saveSoon();
  });

  async function load(): Promise<void> {
    const keys: string[] = [
      totalsKey,
      ...players.map(
        ({ slot }: Player): string => `${checksPrefix}${String(slot)}`,
      ),
    ];
    const data: JSONRecord = await client.storage.notify<JSONRecord>(
      keys,
      (key: string, value: JSONSerializable): void => {
        readShared(key, value);
        publish();
      },
    );
    for (const key of keys) readShared(key, data[key]);
    isLoaded = true;
    publish();
    const shared: JSONSerializable | undefined = data[totalsKey];
    const sharesOwnTotal: boolean =
      typeof shared === "object" &&
      shared !== null &&
      !Array.isArray(shared) &&
      shared[String(selfSlot)] === ownTotal;
    if (!sharesOwnTotal) saveTotals();
    saveSoon();
  }

  readOwn();
  publish();
  // Without an answer, only this player's own progress is shown.
  load().catch((): void => undefined);

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): RoomProgress => snapshot,
    refresh: (): void => sendMessage(client, "!status"),
  };
}

const stores: WeakMap<Client, PlayerProgressStore> = new WeakMap<
  Client,
  PlayerProgressStore
>();

/** How far everyone is in a connected client's room. */
export function getPlayerProgressStore(client: Client): PlayerProgressStore {
  let store: PlayerProgressStore | undefined = stores.get(client);
  if (!store) {
    store = createPlayerProgressStore(client);
    stores.set(client, store);
  }
  return store;
}
