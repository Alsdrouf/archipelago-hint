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
  /** What this website offers, besides a password. */
  signIn: AccountResponse["signIn"];
  /** Asks the server who is signed in. */
  refresh: () => Promise<void>;
};

const NOTHING_ELSE: AccountResponse["signIn"] = {
  providers: [],
  hasPasskeys: false,
};

/** Kept by the server, in a cookie that scripts can't read. */
export const useAccount: UseBoundStore<StoreApi<AccountState>> =
  create<AccountState>()((set): AccountState => ({
    status: "loading",
    account: null,
    rooms: null,
    signIn: NOTHING_ELSE,
    refresh: async (): Promise<void> => {
      try {
        const { account, rooms, signIn } = (await callApi(
          "GET",
          "/account",
        )) as AccountResponse;
        set({ status: "ready", account, rooms, signIn });
      } catch {
        set({
          status: "off",
          account: null,
          rooms: null,
          signIn: NOTHING_ELSE,
        });
      }
    },
  }));

/** Waits for the first answer of the server. */
export async function findRoomAddresses(): Promise<RoomAddresses | null> {
  const { status, refresh } = useAccount.getState();
  if (status === "loading") await refresh();
  return useAccount.getState().rooms;
}
