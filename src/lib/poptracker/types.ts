/**
 * What the tracker worker and the page send each other. Only plain data
 * crosses, so a pack's scripts never see the page or the connection.
 */

/**
 * PopTracker's AccessibilityLevel values, worst to best. Unknown is this app's
 * own, for maps without rules.
 */
export const LEVEL = {
  None: 0,
  Partial: 1,
  Unknown: 2,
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

/** The star on a location: a hint, or a hint someone marked as a priority. Blocked ones can't be reached yet. */
export type PinMark =
  | "none"
  | "hint"
  | "hint-blocked"
  | "priority"
  | "priority-blocked";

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
  /** The region behind it, when this is an entrance and not a check. */
  leadsTo: string | null;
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

/** A Universal Tracker map: map and location files. The rules are the world's code. */
export type WorldMap = {
  /** The text of each maps file. */
  maps: string[];
  /** The text of each locations file. */
  locations: string[];
  /** "Location/Section" to location id, where the names differ. */
  names: Record<string, number>;
  /** The .apworld itself, whose Python code has the rules. */
  archive: Uint8Array;
  /** The world's folder in it, or empty when it can't be run. */
  module: string;
};

/** Whether it's known what can be reached. */
export type RulesStatus = "ready" | "loading" | "unavailable";

/** What a world's rules allow, as logic.py writes it. */
export type Reach = {
  /** Location ids. */
  normal: number[];
  /** Location ids that need glitches. */
  glitched: number[];
  /** By name: 0 not reachable, 1 reachable or 2 with glitches, and the region behind it. */
  entrances: Record<string, [level: number, region: string]>;
  /** Whether the world's rules know of glitches. */
  canGlitch: boolean;
  /** Which map to show first, or -1. */
  map: number;
};

/** The colors and stars that a tracker can show, in the order to list them. */
export type Legend = { levels: Level[]; marks: Exclude<PinMark, "none">[] };

export type TrackerState = {
  items: ItemView[];
  /** Item code to the id of the item that provides it. */
  codes: Record<string, number>;
  pins: PinView[];
  legend: Legend;
  /** None of the player's checks are on this map, so it's likely another game's. */
  noMatch: boolean;
  /** The map to show until the player picks one, or empty. */
  firstMap: string;
  rules: RulesStatus;
  /** Why the rules are unavailable. */
  rulesError: string;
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
  /** Archipelago's item flags. */
  flags: number;
  /** Where it was. */
  location: number;
};

export type ToWorker =
  | {
      type: "load";
      /** Text files of the pack, by path from its top folder. */
      files: Record<string, string>;
      variant: string;
      /** Shown instead of running a pack's scripts. */
      world: WorldMap | null;
      wasm: string;
      /** Address of the Python files, for a world's rules. */
      python: string;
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
      slotName: string;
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
