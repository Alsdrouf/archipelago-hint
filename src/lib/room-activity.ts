import {
  ACTIVITY_KEY,
  checksKey,
  HISTORY_PAGE,
  historyKey,
  ROOM_ID_KEY,
  type HistoryRow,
  type PlayerActivity,
  type RoomActivity,
  type SlotChecks,
} from "@api/contract";
import type { Client, JSONSerializable } from "archipelago.js";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { ClientStore } from "@/lib/client-store";
import { createRoomValueStore, isRecord } from "@/lib/room-value";

function isNumber(value: JSONSerializable | undefined): value is number {
  return typeof value === "number";
}

function isTime(value: JSONSerializable | undefined): value is number | null {
  return value === null || isNumber(value);
}

function toNumbers(value: JSONSerializable | undefined): number[] {
  return Array.isArray(value) ? value.filter(isNumber) : [];
}

function toPlayerActivity(value: JSONSerializable): PlayerActivity | null {
  if (!isRecord(value)) return null;
  const { checked, total, lastCheckAt, playedSeconds, finishedAt } = value;
  return isNumber(checked) &&
    isNumber(total) &&
    isNumber(playedSeconds) &&
    isTime(lastCheckAt) &&
    isTime(finishedAt)
    ? { checked, total, lastCheckAt, playedSeconds, finishedAt }
    : null;
}

function toActivity(value: JSONSerializable): RoomActivity | null {
  if (!isRecord(value)) return null;
  const { historyCount, players } = value;
  if (!isNumber(historyCount) || !isRecord(players)) return null;
  return {
    historyCount,
    players: Object.fromEntries(
      Object.entries(players).flatMap(
        ([slot, one]: [string, JSONSerializable]): [
          string,
          PlayerActivity,
        ][] => {
          const player: PlayerActivity | null = toPlayerActivity(one);
          return player ? [[slot, player]] : [];
        },
      ),
    ),
  };
}

const getActivityStore: (client: Client) => ClientStore<RoomActivity | null> =
  createRoomValueStore<RoomActivity>({
    key: ACTIVITY_KEY,
    parse: toActivity,
    changes: true,
  });

const getRoomIdStore: (client: Client) => ClientStore<string | null> =
  createRoomValueStore<string>({
    key: ROOM_ID_KEY,
    parse: (value: JSONSerializable): string | null =>
      isRecord(value) &&
      typeof value["id"] === "string" &&
      /^[a-z0-9]+$/.test(value["id"])
        ? value["id"]
        : null,
  });

function useStore<T>({ subscribe, getSnapshot }: ClientStore<T>): T {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Who does how much and when. Null when another website hosts the room. */
export function useRoomActivity(client: Client): RoomActivity | null {
  return useStore(getActivityStore(client));
}

/** The room on the website that hosts it. Null when it isn't one like this. */
export function useRoomId(client: Client): string | null {
  return useStore(getRoomIdStore(client));
}

/** The checks of any player, or null until they are there. */
export function useSlotChecks(
  client: Client,
  /** Null for nobody. */
  slot: number | null,
): SlotChecks | null {
  const activity: RoomActivity | null = useRoomActivity(client);
  const checked: number | undefined =
    slot === null ? undefined : activity?.players[String(slot)]?.checked;
  const [loaded, setLoaded] = useState<{
    slot: number;
    checks: SlotChecks;
  } | null>(null);

  useEffect((): (() => void) | undefined => {
    if (slot === null || checked === undefined) return undefined;
    let isCurrent: boolean = true;
    client.storage
      .fetch<JSONSerializable>(checksKey(slot))
      .then((value: JSONSerializable): void => {
        if (!isCurrent || !isRecord(value)) return;
        const checks: SlotChecks = {
          done: toNumbers(value["done"]),
          left: toNumbers(value["left"]),
        };
        setLoaded({ slot, checks });
      })
      // The next check tries it again.
      .catch((): void => undefined);
    return (): void => {
      isCurrent = false;
    };
  }, [client, slot, checked]);

  return loaded !== null && loaded.slot === slot ? loaded.checks : null;
}

function isHistoryRow(value: JSONSerializable): boolean {
  return (
    Array.isArray(value) &&
    value.length === 7 &&
    value.every((part: JSONSerializable): boolean => isNumber(part))
  );
}

/** Everything that was found, oldest first. Null until it is there. */
export function useHistory(client: Client): readonly HistoryRow[] | null {
  const count: number | undefined = useRoomActivity(client)?.historyCount;
  const [rows, setRows] = useState<readonly HistoryRow[] | null>(null);
  const known: number = rows?.length ?? 0;

  useEffect((): (() => void) | undefined => {
    if (count === undefined) return undefined;
    let isCurrent: boolean = true;
    async function load(total: number): Promise<void> {
      // Only the last page that is there can have more by now.
      const first: number = Math.floor(known / HISTORY_PAGE);
      const pages: HistoryRow[][] = [];
      for (let page: number = first; page * HISTORY_PAGE < total; page += 1) {
        const value: JSONSerializable =
          await client.storage.fetch<JSONSerializable>(historyKey(page));
        if (!Array.isArray(value)) return;
        pages.push(value.filter(isHistoryRow) as unknown as HistoryRow[]);
      }
      if (!isCurrent) return;
      setRows((current: readonly HistoryRow[] | null): HistoryRow[] => [
        ...(current ?? []).slice(0, first * HISTORY_PAGE),
        ...pages.flat(),
      ]);
    }
    if (rows === null || count !== known) {
      load(count).catch((): void => undefined);
    }
    return (): void => {
      isCurrent = false;
    };
    // Only new rows on the server are a reason to load again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, count]);

  return rows;
}
