import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  ACCENT_STORAGE,
  isAccent,
  USUAL_ACCENT,
  type Accent,
} from "@/lib/look";

type SavedAccent = {
  accent: Accent;
  setAccent: (accent: Accent) => void;
};

/** The color of buttons, switches and links, kept in this browser. */
export const useAccent = create<SavedAccent>()(
  persist<SavedAccent, [], [], Pick<SavedAccent, "accent">>(
    (set): SavedAccent => ({
      accent: USUAL_ACCENT,
      setAccent: (accent: Accent): void => {
        set({ accent });
      },
    }),
    {
      name: ACCENT_STORAGE,
      partialize: ({ accent }: SavedAccent): Pick<SavedAccent, "accent"> => ({
        accent,
      }),
      // Storage can hold anything.
      merge: (saved: unknown, current: SavedAccent): SavedAccent => {
        const accent: unknown =
          typeof saved === "object" && saved !== null && "accent" in saved
            ? saved.accent
            : undefined;
        return isAccent(accent) ? { ...current, accent } : current;
      },
    },
  ),
);
