import {
  create,
  type Mutate,
  type StoreApi,
  type UseBoundStore,
} from "zustand";
import { persist } from "zustand/middleware";

/** The part that is written to storage. */
type StoredSettings = { detailsOnHover: boolean };

type TrackerSettings = StoredSettings & {
  setDetailsOnHover: (detailsOnHover: boolean) => void;
};

type TrackerSettingsStore = Mutate<
  StoreApi<TrackerSettings>,
  [["zustand/persist", StoredSettings]]
>;

/** How the user likes the tracker, for every game and pack in this browser. */
export const useTrackerSettings: UseBoundStore<TrackerSettingsStore> =
  create<TrackerSettings>()(
    persist(
      (set): TrackerSettings => ({
        detailsOnHover: true,
        setDetailsOnHover: (detailsOnHover: boolean): void => {
          set({ detailsOnHover });
        },
      }),
      {
        name: "archipelago-hint:tracker",
        partialize: ({ detailsOnHover }: TrackerSettings): StoredSettings => ({
          detailsOnHover,
        }),
        // Storage can hold anything, so only an actual yes or no is used.
        merge: (saved: unknown, current: TrackerSettings): TrackerSettings =>
          typeof saved === "object" &&
          saved !== null &&
          "detailsOnHover" in saved &&
          typeof saved.detailsOnHover === "boolean"
            ? { ...current, detailsOnHover: saved.detailsOnHover }
            : current,
      },
    ),
  );
