import type { Account, AccountResponse, RoomAddresses } from "@api/contract";
import { create, type StoreApi, type UseBoundStore } from "zustand";

import { callApi } from "@/lib/api";

type AccountState = {
  /** "off" when this website runs without the API, or can't reach it. */
  status: "loading" | "off" | "ready";
  /** Null when signed out. */
  account: Account | null;
  /** Where the rooms of this website are. Null without the API. */
  rooms: RoomAddresses | null;
  /** Asks the server who is signed in. */
  refresh: () => Promise<void>;
};

/** Kept by the server, in a cookie that scripts can't read. */
export const useAccount: UseBoundStore<StoreApi<AccountState>> =
  create<AccountState>()((set): AccountState => ({
    status: "loading",
    account: null,
    rooms: null,
    refresh: async (): Promise<void> => {
      try {
        const { account, rooms } = (await callApi(
          "GET",
          "/account",
        )) as AccountResponse;
        set({ status: "ready", account, rooms });
      } catch {
        set({ status: "off", account: null, rooms: null });
      }
    },
  }));

/** Waits for the first answer of the server. */
export async function findRoomAddresses(): Promise<RoomAddresses | null> {
  const { status, refresh } = useAccount.getState();
  if (status === "loading") await refresh();
  return useAccount.getState().rooms;
}
