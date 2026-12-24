import { create, type StoreApi, type UseBoundStore } from "zustand";

type RoomPasswordState = {
  /** What this visitor entered for the room, until the page is closed. */
  password: string | null;
  remember: (password: string) => void;
};

/** So that opening the hints doesn't ask for it again. */
export const useRoomPassword: UseBoundStore<StoreApi<RoomPasswordState>> =
  create<RoomPasswordState>()((set): RoomPasswordState => ({
    password: null,
    remember: (password: string): void => set({ password }),
  }));
