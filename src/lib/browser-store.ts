/** One kind of thing kept in the browser (IndexedDB), for what localStorage is too small for. */
export type BrowserStore = {
  /** What was saved, which can be from an older version of this app. */
  load: (key: string) => Promise<unknown>;
  save: (key: string, value: unknown) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

function open(database: string, store: string): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject): void => {
    const request: IDBOpenDBRequest = indexedDB.open(database, 1);
    request.onupgradeneeded = (): void => {
      request.result.createObjectStore(store);
    };
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void =>
      reject(
        request.error ?? new Error("Couldn't open the browser's storage."),
      );
  });
}

/** Each kind has its own database, as adding to an existing one waits for other tabs. */
export function createBrowserStore(
  database: string,
  store: string,
): BrowserStore {
  async function run<T>(
    mode: IDBTransactionMode,
    action: (objects: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const opened: IDBDatabase = await open(database, store);
    try {
      return await new Promise<T>((resolve, reject): void => {
        const request: IDBRequest<T> = action(
          opened.transaction(store, mode).objectStore(store),
        );
        request.onsuccess = (): void => resolve(request.result);
        request.onerror = (): void =>
          reject(request.error ?? new Error("The browser's storage failed."));
      });
    } finally {
      opened.close();
    }
  }

  return {
    load: (key: string): Promise<unknown> =>
      run<unknown>("readonly", (objects: IDBObjectStore): IDBRequest<unknown> =>
        objects.get(key),
      ),
    save: async (key: string, value: unknown): Promise<void> => {
      await run<IDBValidKey>(
        "readwrite",
        (objects: IDBObjectStore): IDBRequest<IDBValidKey> =>
          objects.put(value, key),
      );
    },
    remove: (key: string): Promise<void> =>
      run<undefined>(
        "readwrite",
        (objects: IDBObjectStore): IDBRequest<undefined> => objects.delete(key),
      ),
  };
}
