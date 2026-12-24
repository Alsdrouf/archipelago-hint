import {
  create,
  type Mutate,
  type StoreApi,
  type UseBoundStore,
} from "zustand";
import { persist } from "zustand/middleware";

import { QUERY_VERSION } from "@/lib/hint-query";

const KEY: string = "archipelago-hint:filters";

/** The searches that filters are saved for. Each has its own filters. */
export type FilterKind =
  "hints" | "checks" | "items" | "history" | "logs" | "options";

export type SavedFilter = { name: string; query: string };

type SavedFilterLists = Record<FilterKind, readonly SavedFilter[]>;

/** The part that is written to storage. */
type StoredFilters = { filters: SavedFilterLists };

type SavedFilters = {
  filters: SavedFilterLists;
  /** Replaces the filter that already has this name, if any. */
  save: (kind: FilterKind, filter: SavedFilter) => void;
  remove: (kind: FilterKind, name: string) => void;
};

export function isSameName(first: string, second: string): boolean {
  return first.toLowerCase() === second.toLowerCase();
}

function isSavedFilter(value: unknown): value is SavedFilter {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "query" in value &&
    typeof value.name === "string" &&
    typeof value.query === "string"
  );
}

/** Storage can hold anything, so only what looks like a filter is used. */
function readList(saved: unknown, kind: FilterKind): readonly SavedFilter[] {
  if (typeof saved !== "object" || saved === null) return [];
  if (!("filters" in saved)) return [];
  const { filters }: { filters: unknown } = saved;
  if (typeof filters !== "object" || filters === null) return [];
  const list: unknown = (filters as Partial<Record<FilterKind, unknown>>)[kind];
  return Array.isArray(list) ? list.filter(isSavedFilter) : [];
}

const NO_FILTERS: SavedFilterLists = {
  hints: [],
  checks: [],
  items: [],
  history: [],
  logs: [],
  options: [],
};

type SavedFiltersStore = Mutate<
  StoreApi<SavedFilters>,
  [["zustand/persist", StoredFilters]]
>;

/** The user's own filters, kept in this browser only and for every room. */
export const useSavedFilters: UseBoundStore<SavedFiltersStore> =
  create<SavedFilters>()(
    persist(
      (set): SavedFilters => ({
        filters: NO_FILTERS,
        save: (kind: FilterKind, filter: SavedFilter): void => {
          set(({ filters }: SavedFilters): Partial<SavedFilters> => {
            const list: readonly SavedFilter[] = filters[kind];
            const index: number = list.findIndex(
              ({ name }: SavedFilter): boolean => isSameName(name, filter.name),
            );
            return {
              filters: {
                ...filters,
                [kind]:
                  index < 0 ? [...list, filter] : list.with(index, filter),
              },
            };
          });
        },
        remove: (kind: FilterKind, name: string): void => {
          set(({ filters }: SavedFilters): Partial<SavedFilters> => ({
            filters: {
              ...filters,
              [kind]: filters[kind].filter(
                (filter: SavedFilter): boolean => filter.name !== name,
              ),
            },
          }));
        },
      }),
      {
        name: KEY,
        version: QUERY_VERSION,
        // Called for filters of any other version, which are then deleted.
        migrate: (): StoredFilters => ({ filters: NO_FILTERS }),
        partialize: ({ filters }: SavedFilters): StoredFilters => ({ filters }),
        merge: (saved: unknown, current: SavedFilters): SavedFilters => ({
          ...current,
          filters: {
            hints: readList(saved, "hints"),
            checks: readList(saved, "checks"),
            items: readList(saved, "items"),
            history: readList(saved, "history"),
            logs: readList(saved, "logs"),
            options: readList(saved, "options"),
          },
        }),
      },
    ),
  );

/** Follows other tabs, which would otherwise overwrite each other's filters. */
export function followOtherTabs(): () => void {
  const handleStorage = (event: StorageEvent): void => {
    if (event.key === KEY) void useSavedFilters.persist.rehydrate();
  };
  window.addEventListener("storage", handleStorage);
  return (): void => window.removeEventListener("storage", handleStorage);
}
