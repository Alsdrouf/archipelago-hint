import type {
  DataPackage,
  DataPackageCache,
  GamePackage,
} from "archipelago.js";

import { createBrowserStore, type BrowserStore } from "@/lib/browser-store";

/**
 * The item and location names of each game, so that opening the page again doesn't
 * download them. Only the last version of a game is kept.
 */
const names: BrowserStore = createBrowserStore(
  "archipelago-hint-names",
  "games",
);

/** Connecting goes on without the saved names if the browser takes longer. */
const LOAD_LIMIT_MS: number = 2000;

/** The version of each game that is known to be saved. */
const savedVersions: Map<string, string> = new Map<string, string>();

function isIds(value: unknown): value is Record<string, number> {
  return typeof value === "object" && value !== null;
}

function isGamePackage(value: unknown): value is GamePackage {
  return (
    typeof value === "object" &&
    value !== null &&
    "checksum" in value &&
    typeof value.checksum === "string" &&
    "item_name_to_id" in value &&
    isIds(value.item_name_to_id) &&
    "location_name_to_id" in value &&
    isIds(value.location_name_to_id)
  );
}

/** Gives a game's names if they are the version that the server uses. */
export const savedNames: DataPackageCache = {
  async getPackage(
    game: string,
    checksum?: string,
  ): Promise<GamePackage | null> {
    // Without one, there is no telling whether they changed.
    if (!checksum) return null;
    const saved: unknown = await Promise.race([
      names.load(game).catch((): null => null),
      new Promise<null>((resolve): void => {
        setTimeout((): void => resolve(null), LOAD_LIMIT_MS);
      }),
    ]);
    if (!isGamePackage(saved) || saved.checksum !== checksum) return null;
    savedVersions.set(game, checksum);
    return saved;
  },
};

/** Saves the games that were downloaded. Without storage, that happens every time. */
export function saveNames({ games }: DataPackage): void {
  for (const [game, content] of Object.entries(games)) {
    const { checksum }: GamePackage = content;
    if (!checksum || savedVersions.get(game) === checksum) continue;
    savedVersions.set(game, checksum);
    names.save(game, content).catch((): void => undefined);
  }
}
