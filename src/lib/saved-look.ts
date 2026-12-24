import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  ACCENT_STORAGE,
  BACKGROUND_STORAGE,
  isAccent,
  isBackground,
  isBackgroundColor,
  BACKGROUND_COLOR_STORAGE,
  USUAL_ACCENT,
  USUAL_BACKGROUND,
  type Accent,
  type Background,
  type BackgroundColor,
} from "@/lib/look";

type SavedChoice<T> = { chosen: T; choose: (value: T) => void };

/**
 * One of several looks, kept in this browser. Storage can hold anything, so `read` gives
 * null for what isn't one of them.
 */
function createSavedChoice<T extends string | null>(
  storageName: string,
  field: string,
  usual: T,
  read: (saved: Readonly<Record<string, unknown>>) => T | null,
): () => SavedChoice<T> {
  return create<SavedChoice<T>>()(
    persist<SavedChoice<T>, [], [], Record<string, T>>(
      (set): SavedChoice<T> => ({
        chosen: usual,
        choose: (chosen: T): void => {
          set({ chosen });
        },
      }),
      {
        name: storageName,
        partialize: ({ chosen }: SavedChoice<T>): Record<string, T> => ({
          [field]: chosen,
        }),
        merge: (saved: unknown, current: SavedChoice<T>): SavedChoice<T> => {
          const chosen: T | null =
            typeof saved === "object" && saved !== null
              ? read(saved as Record<string, unknown>)
              : null;
          return chosen === null ? current : { ...current, chosen };
        },
      },
    ),
  );
}

/** The color of buttons, switches and links. */
export const useAccent: () => SavedChoice<Accent> = createSavedChoice<Accent>(
  ACCENT_STORAGE,
  "accent",
  USUAL_ACCENT,
  ({ accent }) => (isAccent(accent) ? accent : null),
);

type SavedBackground = {
  background: Background;
  /** Whether it reacts to the mouse. The lines stay still otherwise. */
  isInteractive: boolean;
};

/** What is behind the boxes of the page. */
export const useBackground = create<SavedBackground>()(
  persist<SavedBackground>(
    (): SavedBackground => ({
      background: USUAL_BACKGROUND,
      isInteractive: false,
    }),
    {
      name: BACKGROUND_STORAGE,
      merge: (saved: unknown, current: SavedBackground): SavedBackground => {
        if (typeof saved !== "object" || saved === null) return current;
        const { background, isInteractive, isMoving } = saved as Record<
          string,
          unknown
        >;
        return {
          background: isBackground(background)
            ? background
            : current.background,
          // The second is from when there were only lines.
          isInteractive: isInteractive === true || isMoving === true,
        };
      },
    },
  ),
);

/** The color of the background. Null until one is chosen, see usualBackgroundColor. */
export const useBackgroundColor: () => SavedChoice<BackgroundColor | null> =
  createSavedChoice<BackgroundColor | null>(
    BACKGROUND_COLOR_STORAGE,
    "backgroundColor",
    null,
    ({ backgroundColor }) =>
      isBackgroundColor(backgroundColor) ? backgroundColor : null,
  );
