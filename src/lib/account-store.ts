import type { Account, AccountResponse } from "@api/contract";
import { create, type StoreApi, type UseBoundStore } from "zustand";

import { callApi } from "@/lib/api";

type AccountState = {
  /** "off" when this website runs without the API, or can't reach it. */
  status: "loading" | "off" | "ready";
  /** Null when signed out. */
  account: Account | null;
  /** Asks the server who is signed in. */
  refresh: () => Promise<void>;
};

/** Kept by the server, in a cookie that scripts can't read. */
export const useAccount: UseBoundStore<StoreApi<AccountState>> =
  create<AccountState>()((set): AccountState => ({
    status: "loading",
    account: null,
    refresh: async (): Promise<void> => {
      try {
        const { account } = (await callApi(
          "GET",
          "/account",
        )) as AccountResponse;
        set({ status: "ready", account });
      } catch {
        set({ status: "off", account: null });
      }
    },
  }));
