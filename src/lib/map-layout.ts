import type { HintId } from "@/lib/hint-store";

export type Place = { x: number; y: number };

/** Where cards were left on the map. Cards that aren't in here have no place yet. */
export type MapLayout = ReadonlyMap<HintId, Place>;

const PREFIX: string = "archipelago-hint:map:";

function isPlace(value: unknown): value is Place {
  return (
    typeof value === "object" &&
    value !== null &&
    "x" in value &&
    "y" in value &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y)
  );
}

/** The layout is personal, so it stays in this browser. */
export function loadMapLayout(room: string): MapLayout {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(PREFIX + room) ?? "{}",
    );
    if (typeof saved !== "object" || saved === null) return new Map();
    return new Map<HintId, Place>(
      Object.entries(saved).filter(
        (entry: [string, unknown]): entry is [HintId, Place] =>
          isPlace(entry[1]),
      ),
    );
  } catch {
    // Storage can be turned off, or hold something else.
    return new Map<HintId, Place>();
  }
}

export function saveMapLayout(room: string, layout: MapLayout): void {
  try {
    if (layout.size === 0) localStorage.removeItem(PREFIX + room);
    else {
      localStorage.setItem(
        PREFIX + room,
        JSON.stringify(Object.fromEntries(layout)),
      );
    }
  } catch {
    // Without storage, the layout lasts until the map is closed.
  }
}
