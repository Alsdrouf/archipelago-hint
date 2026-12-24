import {
  itemClassifications,
  type Client,
  type Item,
  type JSONRecord,
  type JSONSerializable,
  type Player,
} from "archipelago.js";

import { isRecord } from "@/lib/room-value";
import { itemKind, type ItemKind } from "@/lib/server-feed";

/** A location holds one item, so the location identifies the hint. */
export type HintId = string;

export type HintPlayer = {
  slot: number;
  name: string;
  game: string;
  /** Slots sharing this one's items, when it is an item link group. */
  members: readonly number[];
};

export type RoomHint = {
  id: HintId;
  item: string;
  /** "item" when nothing tells how important it is. */
  kind: ItemKind | "item";
  receiver: HintPlayer;
  finder: HintPlayer;
  location: string;
  entrance: string;
  found: boolean;
  /** Players who marked it as a priority. Empty once it is found. */
  wantedBy: readonly HintPlayer[];
};

export function toHintPlayer(client: Client, slot: number): HintPlayer {
  const { team } = client.players.self;
  const player: Player | undefined = client.players.findPlayer(slot, team);
  const info = client.players.slots[slot];
  return {
    slot,
    name: player?.alias ?? info?.name ?? `Player ${String(slot)}`,
    game: info?.game ?? "",
    members: info?.group_members ?? [],
  };
}

/** An item in a location, as a hint, whether it was hinted or not. */
export function itemToHint(
  client: Client,
  item: Item,
  found: boolean,
): RoomHint {
  return {
    id: `${String(item.sender.slot)}:${String(item.locationId)}`,
    item: item.name,
    kind: itemKind(item),
    receiver: toHintPlayer(client, item.receiver.slot),
    finder: toHintPlayer(client, item.sender.slot),
    location: item.locationName,
    entrance: "",
    found,
    wantedBy: [],
  };
}

/** For each hint, the hints that have to be found before it can be reached. */
export type HintNeeds = Readonly<Record<HintId, readonly HintId[]>>;

export type HintSnapshot = {
  status: "loading" | "ready" | "failed";
  hints: readonly RoomHint[];
  needs: HintNeeds;
};

export type HintStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => HintSnapshot;
  /** Saves which hints block this one, for everyone in the room. */
  setNeeds: (id: HintId, needs: readonly HintId[]) => void;
  /** Saves whether this player wants the hint, for everyone in the room. */
  setPriority: (id: HintId, wanted: boolean) => void;
};

type RawHint = {
  receiver: number;
  finder: number;
  location: number;
  item: number;
  flags: number;
  entrance: string;
  found: boolean;
};

const EMPTY: HintSnapshot = { status: "loading", hints: [], needs: {} };

function parseHint(value: JSONSerializable): RawHint | null {
  if (!isRecord(value)) return null;
  const {
    receiving_player: receiver,
    finding_player: finder,
    location,
    item,
    item_flags: flags,
    entrance,
    found,
  } = value;
  if (
    typeof receiver !== "number" ||
    typeof finder !== "number" ||
    typeof location !== "number" ||
    typeof item !== "number"
  ) {
    return null;
  }
  return {
    receiver,
    finder,
    location,
    item,
    flags: typeof flags === "number" ? flags : 0,
    entrance: typeof entrance === "string" ? entrance : "",
    found: found === true,
  };
}

/** Other clients can write to shared storage, so nothing about it is assumed. */
function parseNeeds(value: JSONSerializable | undefined): HintNeeds {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(
      ([id, needs]: [string, JSONSerializable]): [HintId, HintId[]] => [
        id,
        Array.isArray(needs)
          ? needs.filter(
              (need: JSONSerializable): need is string =>
                typeof need === "string",
            )
          : [],
      ],
    ),
  );
}

/**
 * Each player's mark has its own `hint@slot` entry, so that two players marking
 * the same hint at once don't overwrite each other.
 */
function parsePriorities(
  value: JSONSerializable | undefined,
): Map<HintId, number[]> {
  const wanted: Map<HintId, number[]> = new Map<HintId, number[]>();
  if (!isRecord(value)) return wanted;
  for (const [key, isWanted] of Object.entries(value)) {
    const [, id, slot]: (string | undefined)[] =
      /^(\d+:-?\d+)@(\d+)$/.exec(key) ?? [];
    if (isWanted !== true || !id || !slot) continue;
    wanted.set(id, [...(wanted.get(id) ?? []), Number(slot)]);
  }
  return wanted;
}

function hasFlag(flags: number, flag: number): boolean {
  return (flags & flag) === flag;
}

/** What an item is, from the numbers that the server sends. */
export function flagsKind(flags: number): ItemKind {
  return itemKind({
    progression: hasFlag(flags, itemClassifications.progression),
    useful: hasFlag(flags, itemClassifications.useful),
    trap: hasFlag(flags, itemClassifications.trap),
  });
}

function createHintStore(client: Client): HintStore {
  const { team, slot: selfSlot } = client.players.self;
  const needsKey: string = `archipelago-hint:needs:${String(team)}`;
  const priorityKey: string = `archipelago-hint:priority:${String(team)}`;
  const hintsPrefix: string = `_read_hints_${String(team)}_`;
  const hintKeys: string[] = Object.keys(client.players.slots).map(
    (slot: string): string => `${hintsPrefix}${slot}`,
  );

  const listeners: Set<() => void> = new Set<() => void>();
  const rawHints: Map<string, JSONSerializable> = new Map<
    string,
    JSONSerializable
  >();
  let priorities: JSONSerializable | undefined;
  let snapshot: HintSnapshot = EMPTY;

  function publish(changes: Partial<HintSnapshot>): void {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  }

  const toPlayer = (slot: number): HintPlayer => toHintPlayer(client, slot);

  function buildHints(): RoomHint[] {
    // A hint is listed for both its finder and its receiver, so remove doubles.
    const hints: Map<HintId, RoomHint> = new Map<HintId, RoomHint>();
    const wanted: Map<HintId, number[]> = parsePriorities(priorities);
    for (const list of rawHints.values()) {
      if (!Array.isArray(list)) continue;
      for (const value of list) {
        const raw: RawHint | null = parseHint(value);
        if (!raw) continue;
        const id: HintId = `${String(raw.finder)}:${String(raw.location)}`;
        // Its two copies are updated one after the other.
        const found: boolean = raw.found || (hints.get(id)?.found ?? false);
        const gameOf = (slot: number): string =>
          client.players.slots[slot]?.game ?? "";
        hints.set(id, {
          id,
          item: client.package.lookupItemName(gameOf(raw.receiver), raw.item),
          kind: flagsKind(raw.flags),
          receiver: toPlayer(raw.receiver),
          finder: toPlayer(raw.finder),
          location: client.package.lookupLocationName(
            gameOf(raw.finder),
            raw.location,
          ),
          entrance: raw.entrance === "Vanilla" ? "" : raw.entrance,
          found,
          wantedBy: found
            ? []
            : (wanted.get(id) ?? [])
                .filter((slot: number): boolean =>
                  Boolean(client.players.slots[slot]),
                )
                .map(toPlayer),
        });
      }
    }
    return [...hints.values()];
  }

  function handleChange(key: string, value: JSONSerializable): void {
    if (key === needsKey) {
      publish({ needs: parseNeeds(value) });
    } else if (key === priorityKey) {
      priorities = value;
      publish({ hints: buildHints() });
    } else {
      rawHints.set(key, value);
      publish({ hints: buildHints() });
    }
  }

  async function load(): Promise<void> {
    const data: JSONRecord = await client.storage.notify<JSONRecord>(
      [...hintKeys, needsKey, priorityKey],
      handleChange,
    );
    for (const key of hintKeys) {
      const value: JSONSerializable | undefined = data[key];
      // An update that arrived while loading is newer than this.
      if (value !== undefined && !rawHints.has(key)) rawHints.set(key, value);
    }
    priorities ??= data[priorityKey];
    publish({
      status: "ready",
      hints: buildHints(),
      needs: parseNeeds(data[needsKey]),
    });
  }

  client.players.on("aliasUpdated", (): void =>
    publish({ hints: buildHints() }),
  );
  load().catch((): void => publish({ status: "failed" }));

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): HintSnapshot => snapshot,
    setNeeds: (id: HintId, needs: readonly HintId[]): void => {
      // Show it at once. The server's reply then brings the merged result.
      publish({ needs: { ...snapshot.needs, [id]: needs } });
      void client.storage
        .prepare<JSONRecord>(needsKey, {})
        .update({ [id]: [...needs] })
        .commit();
    },
    setPriority: (id: HintId, wanted: boolean): void => {
      const mark: JSONRecord = { [`${id}@${String(selfSlot)}`]: wanted };
      priorities = { ...(isRecord(priorities) ? priorities : {}), ...mark };
      publish({ hints: buildHints() });
      void client.storage
        .prepare<JSONRecord>(priorityKey, {})
        .update(mark)
        .commit();
    },
  };
}

const stores: WeakMap<Client, HintStore> = new WeakMap<Client, HintStore>();

/** The hints of a connected client's room. Loading starts on the first call. */
export function getHintStore(client: Client): HintStore {
  let store: HintStore | undefined = stores.get(client);
  if (!store) {
    store = createHintStore(client);
    stores.set(client, store);
  }
  return store;
}
