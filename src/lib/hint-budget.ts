import type { RoomStateManager } from "archipelago.js";

type HintPoints = Pick<
  RoomStateManager,
  "hintPoints" | "hintCost" | "locationCheckPoints" | "missingLocations"
>;

export type HintBudget = {
  /** Hints that can be bought right now, or null when hints are free. */
  available: number | null;
  /** Location checks until one more, or null when that can't happen. */
  checksUntilNext: number | null;
};

export function getHintBudget({
  hintPoints,
  hintCost,
  locationCheckPoints,
  missingLocations,
}: HintPoints): HintBudget {
  if (hintCost <= 0) return { available: null, checksUntilNext: null };

  // Points can be negative if the host raises the cost after hints were used.
  const available: number = Math.max(0, Math.floor(hintPoints / hintCost));
  const pointsMissing: number = (available + 1) * hintCost - hintPoints;
  const checks: number =
    locationCheckPoints > 0
      ? Math.ceil(pointsMissing / locationCheckPoints)
      : Infinity;

  return {
    available,
    checksUntilNext: checks <= missingLocations.length ? checks : null,
  };
}
