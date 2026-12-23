import { createBrowserStore, type BrowserStore } from "@/lib/browser-store";

/**
 * Keeps one pack per game in the browser (IndexedDB), so it opens again
 * after a reload. Packs are too big for localStorage.
 */

const packs: BrowserStore = createBrowserStore("archipelago-hint", "packs");

export type SavedPack = {
  fileName: string;
  bytes: Uint8Array;
  variant: string;
  /** The zip with the map pictures, for a world's map. */
  pictures?: Uint8Array | undefined;
};

function isSavedPack(value: unknown): value is SavedPack {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = value as Record<string, unknown>;
  return (
    typeof record.fileName === "string" &&
    record.bytes instanceof Uint8Array &&
    typeof record.variant === "string" &&
    (record.pictures === undefined || record.pictures instanceof Uint8Array)
  );
}

/** The pack saved for a game, or null. */
export async function loadSavedPack(game: string): Promise<SavedPack | null> {
  const value: unknown = await packs.load(game);
  return isSavedPack(value) ? value : null;
}

export function savePack(game: string, pack: SavedPack): Promise<void> {
  return packs.save(game, pack);
}

export function forgetPack(game: string): Promise<void> {
  return packs.remove(game);
}
