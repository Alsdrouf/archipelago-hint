export const LOGIN_PATH: string = "/login";

/** Each tab of a connected room has its own page. */
const ROOM_TABS = ["hints", "checks", "items", "history", "tracker"] as const;

export type RoomTab = (typeof ROOM_TABS)[number];

export const DEFAULT_TAB: RoomTab = "hints";

/** The tab at this path. Undefined for other pages. */
export function findTab(path: string): RoomTab | undefined {
  return ROOM_TABS.find((tab: RoomTab): boolean => path === `/${tab}`);
}
