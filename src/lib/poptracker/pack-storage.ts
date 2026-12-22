/**
 * Keeps one pack per game in the browser (IndexedDB), so it opens again
 * after a reload. Packs are too big for localStorage.
 */

const DATABASE: string = "archipelago-hint";
const STORE: string = "packs";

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

function open(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>(
    (resolve: (database: IDBDatabase) => void, reject: (error: Error) => void): void => {
      const request: IDBOpenDBRequest = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = (): void => {
        request.result.createObjectStore(STORE);
      };
      request.onsuccess = (): void => {
        resolve(request.result);
      };
      request.onerror = (): void => {
        reject(request.error ?? new Error("Couldn't open the browser's storage."));
      };
    },
  );
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database: IDBDatabase = await open();
  try {
    return await new Promise<T>(
      (resolve: (value: T) => void, reject: (error: Error) => void): void => {
        const request: IDBRequest<T> = action(
          database.transaction(STORE, mode).objectStore(STORE),
        );
        request.onsuccess = (): void => {
          resolve(request.result);
        };
        request.onerror = (): void => {
          reject(request.error ?? new Error("The browser's storage failed."));
        };
      },
    );
  } finally {
    database.close();
  }
}

/** The pack saved for a game, or null. */
export async function loadSavedPack(game: string): Promise<SavedPack | null> {
  const value: unknown = await run<unknown>(
    "readonly",
    (store: IDBObjectStore): IDBRequest<unknown> => store.get(game),
  );
  return isSavedPack(value) ? value : null;
}

export async function savePack(game: string, pack: SavedPack): Promise<void> {
  await run<IDBValidKey>(
    "readwrite",
    (store: IDBObjectStore): IDBRequest<IDBValidKey> => store.put(pack, game),
  );
}

export async function forgetPack(game: string): Promise<void> {
  await run<undefined>(
    "readwrite",
    (store: IDBObjectStore): IDBRequest<undefined> => store.delete(game),
  );
}
