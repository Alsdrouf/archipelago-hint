import { create } from "zustand";
import { persist } from "zustand/middleware";

import { GLASS_STORAGE } from "@/lib/look";

type SwitchState = { isOn: boolean; setIsOn: (isOn: boolean) => void };

/** A switch that is the same everywhere on the page and stays in this browser. */
function createSavedSwitch(
  storageName: string,
  field: string,
  usual: boolean,
): () => SwitchState {
  return create<SwitchState>()(
    persist<SwitchState, [], [], Record<string, boolean>>(
      (set): SwitchState => ({
        isOn: usual,
        setIsOn: (isOn: boolean): void => {
          set({ isOn });
        },
      }),
      {
        name: storageName,
        partialize: ({ isOn }: SwitchState): Record<string, boolean> => ({
          [field]: isOn,
        }),
        // Storage can hold anything, so only an actual yes or no is used.
        merge: (saved: unknown, current: SwitchState): SwitchState => {
          const isOn: unknown =
            typeof saved === "object" && saved !== null
              ? (saved as Record<string, unknown>)[field]
              : undefined;
          return typeof isOn === "boolean" ? { ...current, isOn } : current;
        },
      },
    ),
  );
}

/** Whether pointing at something on the tracker shows its details. */
export const useDetailsOnHover: () => SwitchState = createSavedSwitch(
  "archipelago-hint:tracker",
  "detailsOnHover",
  true,
);

/** Whether a hint's small map also shows what was found and unlocked before. */
export const usePastLinks: () => SwitchState = createSavedSwitch(
  "archipelago-hint:hint-details",
  "pastLinks",
  true,
);

/** Whether boxes look like glass. */
export const useGlass: () => SwitchState = createSavedSwitch(
  GLASS_STORAGE,
  "glass",
  false,
);

/** Whether the lines behind the page move with the mouse. */
export const useMovingBackground: () => SwitchState = createSavedSwitch(
  "archipelago-hint:background",
  "isMoving",
  false,
);
