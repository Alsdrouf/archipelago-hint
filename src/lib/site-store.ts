import type { AccountResponse, RoomAddress } from "@api/contract";
import { create, type StoreApi, type UseBoundStore } from "zustand";

import { callApi } from "@/lib/api";

type SiteState = {
  /** "off" when this website runs without the API, or can't reach it. */
  status: "loading" | "off" | "ready";
  isAdmin: boolean;
  /** Where the room of this website is. Null without the API. */
  room: RoomAddress | null;
  hasPasskeys: boolean;
  /** Game files that the admin has to look at. */
  waitingGames: number;
  /** Asks the server who is signed in. */
  refresh: () => Promise<void>;
};

const NOTHING = {
  isAdmin: false,
  room: null,
  hasPasskeys: false,
  waitingGames: 0,
} as const;

/** What the API says. Who is signed in is in a cookie that scripts can't read. */
export const useSite: UseBoundStore<StoreApi<SiteState>> = create<SiteState>()(
  (set): SiteState => ({
    status: "loading",
    ...NOTHING,
    refresh: async (): Promise<void> => {
      try {
        const answer = (await callApi("GET", "/account")) as AccountResponse;
        set({ status: "ready", ...answer });
      } catch {
        set({ status: "off", ...NOTHING });
      }
    },
  }),
);

/** Waits for the first answer of the server. */
export async function findRoomAddress(): Promise<RoomAddress | null> {
  const { status, refresh } = useSite.getState();
  if (status === "loading") await refresh();
  return useSite.getState().room;
}
