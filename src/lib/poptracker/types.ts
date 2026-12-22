/**
 * What the tracker worker and the page send each other. Only plain data
 * crosses, so a pack's scripts never see the page or the connection.
 */

/** PopTracker's AccessibilityLevel values, worst to best. */
export const LEVEL = {
  None: 0,
  Partial: 1,
  Inspect: 3,
  SequenceBreak: 5,
  Normal: 6,
  Cleared: 7,
} as const;

export type Level = (typeof LEVEL)[keyof typeof LEVEL];

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

/** A picture from the pack and its PopTracker filters, such as "@disabled". */
export type PackImage = {
  /** Relative to the pack's top folder. */
  path: string;
  /** PopTracker's img_mods, comma separated. */
  mods: string;
};

export type ItemView = {
  id: number;
  name: string;
  image: PackImage | null;
  /** A count or a label shown over the picture. Empty for none. */
  badge: string;
  badgeColor: string;
};

/** A hint on a location in the player's own world. */
export type SectionHint = {
  item: string;
  /** "progression", "useful", "filler" or "trap". */
  kind: string;
  receiver: string;
  /** Someone in the room marked this hint as a priority. */
  priority: boolean;
};

/** The star on a location: a hint, or a hint someone marked as a priority. */
export type PinMark = "none" | "hint" | "priority";

export type SectionView = {
  /** "Location/Sub location/Section", as packs write it after "@". */
  id: string;
  name: string;
  total: number;
  /** How many checks are left. */
  left: number;
  level: Level;
  image: PackImage | null;
  /** Items that are always in this section, such as bosses. */
  hosted: number[];
  /** Hints not found yet on this section's locations. */
  hints: SectionHint[];
  /** PopTracker's Highlight, which a pack can set: 0 is none. */
  highlight: number;
};

export type MapShape = "rect" | "diamond";

/** One place on a map where a location is drawn. */
export type PinView = {
  key: string;
  location: string;
  map: string;
  x: number;
  y: number;
  size: number;
  border: number;
  shape: MapShape;
  level: Level;
  left: number;
  /** A check left here is hinted or highlighted by the pack. */
  mark: PinMark;
  sections: SectionView[];
};

export type MapView = {
  name: string;
  image: string;
  locationSize: number;
  borderThickness: number;
  shape: MapShape;
};

export type Manifest = {
  name: string;
  gameName: string;
  version: string;
  author: string;
  /** Variant id and its readable name, in the pack's order. */
  variants: { id: string; name: string }[];
};

/** What doesn't change while a pack is loaded. */
export type PackLayout = {
  maps: MapView[];
  /** Layout name to its JSON, as the pack wrote it. */
  layouts: JsonObject;
  /** Class name to its JSON. */
  classes: JsonObject;
};

export type TrackerState = {
  items: ItemView[];
  /** Item code to the id of the item that provides it. */
  codes: Record<string, number>;
  pins: PinView[];
};

export type ClickButton = "left" | "right";

export type ApPlayer = { slot: number; alias: string; game: string };

export type ApHint = SectionHint & { location: number };

export type ApItem = {
  /** Its place in the list of received items, from 0. */
  index: number;
  id: number;
  name: string;
  /** Who found it. */
  player: number;
};

export type ToWorker =
  | {
      type: "load";
      /** Text files of the pack, by path from its top folder. */
      files: Record<string, string>;
      variant: string;
      wasm: string;
    }
  | {
      type: "connect";
      slotData: JsonObject;
      player: number;
      team: number;
      seed: string;
      players: ApPlayer[];
      checked: number[];
      missing: number[];
      game: string;
      itemNames: Record<number, string>;
      locationNames: Record<number, string>;
    }
  | { type: "items"; items: ApItem[] }
  | { type: "locations"; ids: number[] }
  | { type: "hints"; hints: ApHint[] }
  | { type: "retrieved"; key: string; value: JsonValue }
  | { type: "setReply"; key: string; value: JsonValue; old: JsonValue }
  | { type: "click"; item: number; button: ClickButton };

export type FromWorker =
  | { type: "loaded"; layout: PackLayout }
  | { type: "state"; state: TrackerState }
  | { type: "get"; keys: string[] }
  | { type: "notify"; keys: string[] }
  | { type: "log"; line: string; isError: boolean }
  | { type: "failed"; message: string };
