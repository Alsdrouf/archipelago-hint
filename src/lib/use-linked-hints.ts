import type { Client } from "archipelago.js";
import { useMemo, useSyncExternalStore } from "react";

import type { ClientStore } from "@/lib/client-store";
import { linkHints, type LinkedHint } from "@/lib/hint-links";
import { getMissingItems, getRuleNeeds, mergeNeeds } from "@/lib/hint-rules";
import {
  getHintStore,
  toHintPlayer,
  type HintId,
  type HintNeeds,
  type HintPlayer,
  type HintSnapshot,
  type HintStore,
  type RoomHint,
} from "@/lib/hint-store";
import { getItemStore, toFoundHint, type ReceivedItem } from "@/lib/item-store";

export type LinkedHints = {
  status: HintSnapshot["status"];
  hints: readonly RoomHint[];
  linked: readonly LinkedHint[];
  /** Links from the game's rules and those that players made. */
  needs: HintNeeds;
  ruleNeeds: HintNeeds;
  link: (from: HintId, to: HintId) => void;
  unlink: (from: HintId, to: HintId) => void;
  setPriority: (hint: RoomHint, wanted: boolean) => void;
};

/** The room's hints with what they need, and ways to change that. */
export function useLinkedHints(client: Client): LinkedHints {
  const store: HintStore = getHintStore(client);
  const {
    status,
    hints,
    needs: marked,
  }: HintSnapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const itemStore: ClientStore<readonly ReceivedItem[]> = getItemStore(client);
  const items: readonly ReceivedItem[] = useSyncExternalStore(
    itemStore.subscribe,
    itemStore.getSnapshot,
    itemStore.getSnapshot,
  );
  const { slot }: { slot: number } = client.players.self;
  const missing: ReadonlyMap<HintId, readonly string[]> = useMemo(
    (): ReadonlyMap<HintId, readonly string[]> =>
      getMissingItems(
        hints,
        slot,
        new Set<string>(items.map(({ item }: ReceivedItem): string => item)),
      ),
    [hints, slot, items],
  );
  const ruleNeeds: HintNeeds = useMemo(
    (): HintNeeds => getRuleNeeds(hints),
    [hints],
  );
  const needs: HintNeeds = useMemo(
    (): HintNeeds => mergeNeeds(ruleNeeds, marked),
    [ruleNeeds, marked],
  );
  const linked: readonly LinkedHint[] = useMemo(
    (): readonly LinkedHint[] => linkHints(hints, needs, missing),
    [hints, needs, missing],
  );
  return {
    status,
    hints,
    linked,
    needs,
    ruleNeeds,
    link: (from: HintId, to: HintId): void =>
      store.setNeeds(to, [...(marked[to] ?? []), from]),
    unlink: (from: HintId, to: HintId): void =>
      store.setNeeds(
        to,
        (marked[to] ?? []).filter((id: HintId): boolean => id !== from),
      ),
    setPriority: (hint: RoomHint, wanted: boolean): void =>
      store.setPriority(hint.id, wanted),
  };
}

export type HintLinks = Pick<LinkedHints, "linked" | "needs" | "ruleNeeds">;

/**
 * The room's links together with every item the player received, hinted or not, as
 * those can be what unlocked something.
 * @param extra Something else to include, such as what another player got.
 */
export function linkReceived(
  client: Client,
  room: Pick<LinkedHints, "hints" | "linked" | "needs">,
  extra?: RoomHint,
): HintLinks {
  const receiver: HintPlayer = toHintPlayer(client, client.players.self.slot);
  const byId: Map<HintId, RoomHint> = new Map<HintId, RoomHint>(
    getItemStore(client)
      .getSnapshot()
      .map((item: ReceivedItem): RoomHint | null => toFoundHint(item, receiver))
      .filter((hint: RoomHint | null): hint is RoomHint => hint !== null)
      .map((hint: RoomHint): [HintId, RoomHint] => [hint.id, hint]),
  );
  if (extra && !byId.has(extra.id)) byId.set(extra.id, extra);
  // Hints know more, such as the entrance.
  for (const hint of room.hints) byId.set(hint.id, hint);
  const hints: RoomHint[] = [...byId.values()];
  const ruleNeeds: HintNeeds = getRuleNeeds(hints);
  const needs: HintNeeds = mergeNeeds(ruleNeeds, room.needs);
  const missing: Map<HintId, readonly string[]> = new Map<
    HintId,
    readonly string[]
  >(
    room.linked.map((hint: LinkedHint): [HintId, readonly string[]] => [
      hint.id,
      hint.missing,
    ]),
  );
  return { linked: linkHints(hints, needs, missing), needs, ruleNeeds };
}
