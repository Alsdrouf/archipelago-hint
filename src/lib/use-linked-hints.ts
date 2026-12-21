import type { Client } from "archipelago.js";
import { useMemo, useSyncExternalStore } from "react";

import { linkHints, type LinkedHint } from "@/lib/hint-links";
import { getRuleNeeds, mergeNeeds } from "@/lib/hint-rules";
import {
  getHintStore,
  type HintId,
  type HintNeeds,
  type HintSnapshot,
  type HintStore,
  type RoomHint,
} from "@/lib/hint-store";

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
  const ruleNeeds: HintNeeds = useMemo(
    (): HintNeeds => getRuleNeeds(hints),
    [hints],
  );
  const needs: HintNeeds = useMemo(
    (): HintNeeds => mergeNeeds(ruleNeeds, marked),
    [ruleNeeds, marked],
  );
  const linked: readonly LinkedHint[] = useMemo(
    (): readonly LinkedHint[] => linkHints(hints, needs),
    [hints, needs],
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
