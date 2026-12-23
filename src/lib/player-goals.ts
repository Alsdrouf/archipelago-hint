import { GOALS_KEY, type PlayerGoal } from "@api/contract";
import type { Client, JSONSerializable } from "archipelago.js";

import type { ClientStore } from "@/lib/client-store";
import { createRoomValueStore, isRecord } from "@/lib/room-value";

/** By slot. A slot is missing when its goal isn't known. */
export type PlayerGoals = ReadonlyMap<number, PlayerGoal>;

function toGoal(value: JSONSerializable | undefined): PlayerGoal | null {
  if (!isRecord(value)) return null;
  const { goal, related } = value;
  if (goal !== null && typeof goal !== "string") return null;
  return {
    goal,
    related: (Array.isArray(related) ? related : []).flatMap(
      (one: JSONSerializable): PlayerGoal["related"] =>
        isRecord(one) &&
        typeof one["name"] === "string" &&
        typeof one["value"] === "string"
          ? [{ name: one["name"], value: one["value"] }]
          : [],
    ),
  };
}

/** What everyone has to do to win. It never changes during a game. */
export const getPlayerGoalsStore: (
  client: Client,
) => ClientStore<PlayerGoals | null> = createRoomValueStore<PlayerGoals>({
  key: GOALS_KEY,
  parse: (value: JSONSerializable): PlayerGoals | null =>
    isRecord(value)
      ? new Map<number, PlayerGoal>(
          Object.entries(value).flatMap(
            ([slot, one]: [string, JSONSerializable]): [
              number,
              PlayerGoal,
            ][] => {
              const goal: PlayerGoal | null = toGoal(one);
              return goal ? [[Number(slot), goal]] : [];
            },
          ),
        )
      : null,
});
