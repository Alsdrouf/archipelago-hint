import type { LuaEngine, LuaFactory } from "wasmoon";

import {
  clickItem,
  getItemProperty,
  itemBadge,
  itemImage,
  itemName,
  providedCount,
  readItem,
  setItemProperty,
  type JsonItem,
} from "@/lib/poptracker/items";
import { asArray, asNumber, asString, isObject, parseLenientJson } from "@/lib/poptracker/json";
import {
  readLocations,
  readMaps,
  type LocationNode,
  type MapPlace,
  type SectionNode,
} from "@/lib/poptracker/locations";
import { legendFor, type Possible } from "@/lib/poptracker/legend";
import { pinMark } from "@/lib/poptracker/marks";
import { PRELUDE } from "@/lib/poptracker/prelude";
import { rulesLevel, rulesUse, type RuleHost, type Rules, type RulesUse } from "@/lib/poptracker/rules";
import {
  LEVEL,
  type ApHint,
  type ApItem,
  type ApPlayer,
  type ClickButton,
  type ItemView,
  type JsonObject,
  type JsonValue,
  type Level,
  type MapView,
  type PackLayout,
  type PinView,
  type SectionHint,
  type SectionView,
  type TrackerState,
} from "@/lib/poptracker/types";

/** What the runtime tells the page. */
export type TrackerEvents = {
  log: (line: string, isError: boolean) => void;
  get: (keys: string[]) => void;
  notify: (keys: string[]) => void;
};

export type ConnectInfo = {
  slotData: JsonObject;
  player: number;
  team: number;
  seed: string;
  players: ApPlayer[];
  checked: number[];
  missing: number[];
  itemNames: Record<number, string>;
  locationNames: Record<number, string>;
};

type LuaView = {
  name: string;
  icon: string;
  mods: string;
  badge: string;
  badgeColor: string;
};

/** The functions that the prelude puts in "__pt". */
type PreludeApi = {
  run: (path: string) => void;
  clear: (info: JsonObject) => void;
  item: (index: number, id: number, name: string, player: number) => void;
  location: (id: number, name: string) => void;
  retrieved: (key: string, value: JsonValue | undefined) => void;
  setReply: (key: string, value: JsonValue | undefined, old: JsonValue | undefined) => void;
  call: (name: string, args: string[]) => number | boolean;
  locationSections: (id: number) => unknown;
  luaCount: (code: string) => number;
  luaFind: (code: string) => number;
  luaView: (id: number) => LuaView;
  luaClick: (id: number, button: ClickButton) => void;
  changed: (codes: string[], sections: string[], elapsed: number) => void;
};

const PRELUDE_FUNCTIONS: readonly (keyof PreludeApi)[] = [
  "run",
  "clear",
  "item",
  "location",
  "retrieved",
  "setReply",
  "call",
  "locationSections",
  "luaCount",
  "luaFind",
  "luaView",
  "luaClick",
  "changed",
];

function isPreludeApi(value: unknown): value is PreludeApi {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = value as Record<string, unknown>;
  return PRELUDE_FUNCTIONS.every(
    (name: keyof PreludeApi): boolean => typeof record[name] === "function",
  );
}

/** Lua can't take null: it becomes nil. */
function forLua(value: JsonValue): JsonValue | undefined {
  return value === null ? undefined : value;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "");
}

/** What the worker asks of a tracker, whichever kind of map it shows. */
export type TrackerRuntime = Pick<
  Tracker,
  | "close"
  | "layout"
  | "takeDirty"
  | "connect"
  | "receive"
  | "check"
  | "retrieved"
  | "setReply"
  | "setHints"
  | "click"
  | "state"
>;

/** A PopTracker pack running against one player's Archipelago state. */
export class Tracker {
  private readonly files: Map<string, string> = new Map<string, string>();
  private readonly lowerFiles: Map<string, string> = new Map<string, string>();
  private readonly items: JsonItem[] = [];
  private readonly locations: LocationNode[] = [];
  private readonly locationsById: Map<string, LocationNode> = new Map<string, LocationNode>();
  private readonly sectionsById: Map<string, SectionNode> = new Map<string, SectionNode>();
  private readonly maps: MapView[] = [];
  private readonly layouts: JsonObject = {};
  private readonly classes: JsonObject = {};
  private readonly highlights: Map<string, number> = new Map<string, number>();
  private luaItemCount: number = 0;
  private lua: PreludeApi | null = null;

  private hints: ApHint[] = [];
  private players: ApPlayer[] = [];
  private itemNames: Record<number, string> = {};
  private locationNames: Record<number, string> = {};

  private readonly changedCodes: Set<string> = new Set<string>();
  private readonly changedSections: Set<string> = new Set<string>();
  /** Levels and rule results, until anything changes. */
  private readonly levelCache: Map<string, Level> = new Map<string, Level>();
  private readonly callCache: Map<string, number | boolean> = new Map<string, number | boolean>();
  private readonly visiting: Set<string> = new Set<string>();
  /** Until the pack adds more locations. */
  private possibleLevels: Omit<Possible, "hints"> | null = null;
  /** Whether the pack says where any of the room's locations is. */
  private canPlaceHints: boolean = false;
  private lastSettle: number = Date.now();
  /** Whether the page needs a new state. */
  private dirty: boolean = true;

  private constructor(
    files: Record<string, string>,
    private readonly variant: string,
    private readonly events: TrackerEvents,
    private readonly engine: LuaEngine,
  ) {
    for (const [path, text] of Object.entries(files)) {
      const normal: string = normalizePath(path);
      this.files.set(normal, text);
      this.lowerFiles.set(normal.toLowerCase(), text);
    }
  }

  /** Loads a pack's text files and runs its init.lua. */
  static async create(
    factory: LuaFactory,
    files: Record<string, string>,
    variant: string,
    events: TrackerEvents,
  ): Promise<Tracker> {
    const engine: LuaEngine = await factory.createEngine({
      enableProxy: false,
      injectObjects: false,
    });
    const tracker: Tracker = new Tracker(files, variant, events, engine);
    engine.global.set("__host", tracker.host());
    engine.doStringSync(PRELUDE);
    const api: unknown = engine.global.get("__pt");
    if (!isPreludeApi(api)) throw new Error("The tracker's Lua setup failed.");
    tracker.lua = api;
    api.run("scripts/init.lua");
    tracker.settle();
    return tracker;
  }

  close(): void {
    this.engine.global.close();
  }

  layout(): PackLayout {
    return { maps: this.maps, layouts: this.layouts, classes: this.classes };
  }

  /** Whether something changed since the last call. */
  takeDirty(): boolean {
    const dirty: boolean = this.dirty;
    this.dirty = false;
    return dirty;
  }

  // ---- Archipelago events ----

  connect(info: ConnectInfo): void {
    this.players = info.players;
    this.itemNames = info.itemNames;
    this.locationNames = info.locationNames;
    this.api().clear({
      slotData: info.slotData,
      player: info.player,
      team: info.team,
      seed: info.seed,
      checked: info.checked,
      missing: info.missing,
    });
    this.canPlaceHints = [...info.checked, ...info.missing].some((id: number): boolean => {
      const paths: unknown = this.api().locationSections(id);
      return Array.isArray(paths) && paths.length > 0;
    });
    this.settle();
  }

  receive(items: ApItem[]): void {
    for (const { index, id, name, player } of items) {
      this.api().item(index, id, name, player);
    }
    this.settle();
  }

  check(ids: number[]): void {
    for (const id of ids) {
      this.api().location(id, this.locationNames[id] ?? `Location ${String(id)}`);
    }
    this.settle();
  }

  retrieved(key: string, value: JsonValue): void {
    this.api().retrieved(key, forLua(value));
    this.settle();
  }

  setReply(key: string, value: JsonValue, old: JsonValue): void {
    this.api().setReply(key, forLua(value), forLua(old));
    this.settle();
  }

  /** Hints on the player's own locations that aren't found yet. */
  setHints(hints: ApHint[]): void {
    this.hints = hints;
    this.dirty = true;
  }

  click(id: number, button: ClickButton): void {
    if (id > this.items.length) this.api().luaClick(id, button);
    else {
      const item: JsonItem | undefined = this.items[id - 1];
      if (!item) return;
      for (const changed of clickItem(item, button, (code: string) => this.findItem(code))) {
        this.itemChanged(changed);
      }
    }
    this.settle();
  }

  // ---- State for the page ----

  state(): TrackerState {
    this.forget();
    const items: ItemView[] = this.items.map(
      (item: JsonItem): ItemView => ({
        id: item.id,
        name: itemName(item),
        image: itemImage(item, (code: string) => this.findItem(code)),
        badge: itemBadge(item),
        badgeColor: item.badgeColor,
      }),
    );
    for (let id = this.items.length + 1; id <= this.items.length + this.luaItemCount; id += 1) {
      const view: LuaView = this.api().luaView(id);
      const [path = "", ...mods] = view.icon.split("\n");
      items.push({
        id,
        name: view.name,
        image: path === "" ? null : { path, mods: [...mods, view.mods].filter(Boolean).join(",") },
        badge: view.badge,
        badgeColor: view.badgeColor,
      });
    }
    const pins: PinView[] = this.pins(this.hintsBySection());
    return {
      items,
      codes: this.layoutCodes(),
      pins,
      legend: legendFor(pins, this.possible()),
      noMatch: false,
      firstMap: "",
      rules: "ready",
      rulesError: "",
    };
  }

  private possible(): Possible {
    this.possibleLevels ??= this.findPossibleLevels();
    return {
      ...this.possibleLevels,
      hints: this.canPlaceHints || this.highlights.size > 0,
    };
  }

  /** What the pack's rules and scripts can give, as far as their text tells. */
  private findPossibleLevels(): Omit<Possible, "hints"> {
    const rules: Rules[] = this.locations.flatMap((location: LocationNode): Rules[] => [
      location.access,
      ...location.sections.map((section: SectionNode): Rules => section.access),
    ]);
    const uses: RulesUse[] = rules.map(rulesUse);
    const isScripted: boolean = uses.some(({ scripted }: RulesUse): boolean => scripted);
    const inScripts = (name: string): boolean =>
      isScripted &&
      [...this.files].some(
        ([path, text]: [string, string]): boolean =>
          path.endsWith(".lua") && text.includes(`AccessibilityLevel.${name}`),
      );
    return {
      none: rules.some((rule: Rules): boolean => rule !== null),
      inspect: uses.some(({ inspect }: RulesUse): boolean => inspect) || inScripts("Inspect"),
      sequenceBreak:
        uses.some(({ optional }: RulesUse): boolean => optional) ||
        inScripts("SequenceBreak"),
    };
  }

  /** The item behind each code that the layouts show. */
  private layoutCodes(): Record<string, number> {
    const codes: Record<string, number> = {};
    const visit = (node: JsonValue | undefined): void => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
      } else if (isObject(node)) {
        if (node.type === "item") this.addCode(codes, asString(node.item));
        if (node.type === "itemgrid") {
          for (const row of asArray(node.rows)) {
            for (const code of asArray(row)) this.addCode(codes, asString(code));
          }
        }
        for (const value of Object.values(node)) {
          if (typeof value === "object") visit(value);
        }
      }
    };
    visit(this.layouts);
    for (const location of this.locations) {
      for (const section of location.sections) {
        for (const code of section.hosted) this.addCode(codes, code);
      }
    }
    return codes;
  }

  private addCode(codes: Record<string, number>, code: string): void {
    if (code === "" || code in codes) return;
    const item: JsonItem | undefined = this.findItem(code);
    if (item) codes[code] = item.id;
    else if (this.luaItemCount > 0) {
      const id: number = this.api().luaFind(code);
      if (id > 0) codes[code] = id;
    }
  }

  /** Puts each hint on the sections that the pack maps its location to. */
  private hintsBySection(): Map<string, SectionHint[]> {
    const bySection: Map<string, SectionHint[]> = new Map<string, SectionHint[]>();
    for (const { location, ...hint } of this.hints) {
      const paths: unknown = this.api().locationSections(location);
      if (!Array.isArray(paths)) continue;
      for (const path of paths) {
        const section: SectionNode | undefined =
          typeof path === "string" ? this.findSection(path) : undefined;
        if (!section) continue;
        bySection.set(section.id, [...(bySection.get(section.id) ?? []), hint]);
      }
    }
    return bySection;
  }

  private pins(hints: Map<string, SectionHint[]>): PinView[] {
    const pins: PinView[] = [];
    const maps: Map<string, MapView> = new Map<string, MapView>(
      this.maps.map((map: MapView): [string, MapView] => [map.name, map]),
    );
    for (const location of this.locations) {
      if (location.places.length === 0 || !this.isVisible(location)) continue;
      const sections: SectionView[] = location.sections
        .map((section: SectionNode): SectionNode | undefined =>
          section.ref === "" ? section : this.findSection(section.ref),
        )
        .filter(
          (section: SectionNode | undefined): section is SectionNode =>
            section !== undefined && this.isSectionVisible(section),
        )
        .map((section: SectionNode): SectionView => this.sectionView(section, hints));
      if (sections.length === 0) continue;
      const level: Level = pinLevel(sections);
      const left: number = sections.reduce(
        (sum: number, section: SectionView): number => sum + section.left,
        0,
      );
      location.places.forEach((place: MapPlace, index: number): void => {
        const map: MapView | undefined = maps.get(place.map);
        if (!map || !this.placeVisible(place)) return;
        pins.push({
          key: `${location.id}#${String(index)}`,
          location: location.name,
          map: place.map,
          x: place.x,
          y: place.y,
          size: place.size ?? map.locationSize,
          border: place.border ?? map.borderThickness,
          shape: place.shape ?? map.shape,
          level,
          left,
          mark: pinMark(sections),
          sections,
        });
      });
    }
    return pins;
  }

  private sectionView(section: SectionNode, hints: Map<string, SectionHint[]>): SectionView {
    const { total, left } = this.sectionCounts(section);
    return {
      id: section.id,
      name: section.name,
      total,
      left,
      level: left === 0 ? LEVEL.Cleared : this.sectionLevel(section),
      image: left === 0 ? section.opened : section.unopened,
      hosted: section.hosted
        .map((code: string): number => this.findItem(code)?.id ?? 0)
        .filter((id: number): boolean => id > 0),
      hints: hints.get(section.id) ?? [],
      highlight: this.highlights.get(section.id) ?? 0,
      leadsTo: null,
    };
  }

  /** Sections that only hold items count as one check, done when all are found. */
  private sectionCounts(section: SectionNode): { total: number; left: number } {
    if (section.total > 0 || section.hosted.length === 0) {
      return { total: section.total, left: section.left };
    }
    const found: boolean = section.hosted.every(
      (code: string): boolean => this.count(code) > 0,
    );
    return { total: 1, left: found ? 0 : 1 };
  }

  // ---- Logic ----

  private ruleHost: RuleHost = {
    count: (code: string): number => this.count(code),
    call: (name: string, args: string[]): number | boolean => {
      const key: string = `${name}|${args.join("|")}`;
      const cached: number | boolean | undefined = this.callCache.get(key);
      if (cached !== undefined) return cached;
      const result: number | boolean = this.api().call(name, args);
      this.callCache.set(key, result);
      return result;
    },
    levelOf: (path: string): Level => {
      const section: SectionNode | undefined = this.findSection(path);
      if (section) return this.sectionLevel(section);
      const location: LocationNode | undefined = this.findLocation(path);
      return location ? this.locationLevel(location) : LEVEL.None;
    },
  };

  private cached(key: string, compute: () => Level): Level {
    const known: Level | undefined = this.levelCache.get(key);
    if (known !== undefined) return known;
    // A rule that leads back to itself can't be met.
    if (this.visiting.has(key)) return LEVEL.None;
    this.visiting.add(key);
    try {
      const level: Level = compute();
      this.levelCache.set(key, level);
      return level;
    } finally {
      this.visiting.delete(key);
    }
  }

  private rules(rules: Rules): Level {
    return rulesLevel(rules, this.ruleHost);
  }

  private locationLevel(location: LocationNode): Level {
    return this.cached(`L${location.id}`, (): Level => {
      const parent: LocationNode | null =
        location.parent ??
        (location.parentName === "" ? null : (this.findLocation(location.parentName) ?? null));
      const own: Level = this.rules(location.access);
      return parent ? (Math.min(own, this.locationLevel(parent)) as Level) : own;
    });
  }

  private sectionLevel(section: SectionNode): Level {
    return this.cached(
      `S${section.id}`,
      (): Level =>
        Math.min(this.locationLevel(section.location), this.rules(section.access)) as Level,
    );
  }

  private isVisible(location: LocationNode): boolean {
    const own: boolean = this.rules(location.visibility) >= LEVEL.SequenceBreak;
    return own && (location.parent ? this.isVisible(location.parent) : true);
  }

  private isSectionVisible(section: SectionNode): boolean {
    return this.rules(section.visibility) >= LEVEL.SequenceBreak && this.isVisible(section.location);
  }

  private placeVisible(place: MapPlace): boolean {
    if (place.restrict !== null && this.rules(place.restrict) < LEVEL.SequenceBreak) return false;
    return place.force === null || this.rules(place.force) < LEVEL.SequenceBreak;
  }

  private count(code: string): number {
    let count: number = 0;
    for (const item of this.items) count += providedCount(item, code);
    if (this.luaItemCount > 0) count += this.api().luaCount(code);
    return count;
  }

  // ---- Lookups ----

  private findItem(code: string): JsonItem | undefined {
    return this.items.find((item: JsonItem): boolean => item.allCodes.has(code));
  }

  private findSection(path: string): SectionNode | undefined {
    const exact: SectionNode | undefined = this.sectionsById.get(path);
    if (exact) return exact;
    // Some packs leave out the top locations.
    for (const [id, section] of this.sectionsById) {
      if (id.endsWith(`/${path}`)) return section;
    }
    return undefined;
  }

  private findLocation(path: string): LocationNode | undefined {
    const exact: LocationNode | undefined = this.locationsById.get(path);
    if (exact) return exact;
    for (const [id, location] of this.locationsById) {
      if (id.endsWith(`/${path}`) || location.name === path) return location;
    }
    return undefined;
  }

  private read(path: string): string | undefined {
    const normal: string = normalizePath(path);
    // A variant's folder comes first, as in PopTracker.
    for (const candidate of [`${this.variant}/${normal}`, normal]) {
      const text: string | undefined =
        this.files.get(candidate) ?? this.lowerFiles.get(candidate.toLowerCase());
      if (text !== undefined) return text;
    }
    return undefined;
  }

  private readJson(path: string): JsonValue | undefined {
    const text: string | undefined = this.read(path);
    if (text === undefined) {
      this.events.log(`Missing file: ${path}`, true);
      return undefined;
    }
    try {
      return parseLenientJson(text);
    } catch (error: unknown) {
      this.events.log(`Couldn't read ${path}: ${String(error)}`, true);
      return undefined;
    }
  }

  private api(): PreludeApi {
    if (!this.lua) throw new Error("The tracker isn't ready.");
    return this.lua;
  }

  // ---- Changes ----

  private itemChanged(item: JsonItem): void {
    for (const code of item.allCodes) this.changedCodes.add(code);
    this.touch();
  }

  private touch(): void {
    this.forget();
    this.dirty = true;
  }

  /** Rules can read Lua globals too, which change without telling. */
  private forget(): void {
    this.levelCache.clear();
    this.callCache.clear();
  }

  /** Runs the pack's watches until nothing more changes. */
  private settle(): void {
    this.forget();
    for (let round = 0; round < 20; round += 1) {
      const codes: string[] = [...this.changedCodes];
      const sections: string[] = [...this.changedSections];
      this.changedCodes.clear();
      this.changedSections.clear();
      const now: number = Date.now();
      this.api().changed(codes, sections, (now - this.lastSettle) / 1000);
      this.lastSettle = now;
      if (this.changedCodes.size === 0 && this.changedSections.size === 0) return;
    }
    this.events.log("Stopped a pack's watches that kept changing each other.", true);
  }

  // ---- What Lua can call ----

  private host(): Record<string, (...args: never[]) => unknown> {
    return {
      log: (line: unknown, isError: unknown): void => {
        this.events.log(String(line), isError === true);
      },
      variant: (): string => this.variant,
      read: (path: unknown): string | undefined => this.read(String(path)),
      addItems: (path: unknown): boolean => {
        const raw: JsonValue | undefined = this.readJson(String(path));
        if (raw === undefined) return false;
        if (this.luaItemCount > 0) {
          this.events.log("Items added after Lua items aren't supported.", true);
          return false;
        }
        for (const entry of asArray(raw)) {
          const item: JsonItem | null = readItem(this.items.length + 1, entry);
          if (item) this.items.push(item);
        }
        this.touch();
        return true;
      },
      addMaps: (path: unknown): boolean => {
        const raw: JsonValue | undefined = this.readJson(String(path));
        if (raw === undefined) return false;
        this.maps.push(...readMaps(raw));
        return true;
      },
      addLocations: (path: unknown): boolean => {
        const raw: JsonValue | undefined = this.readJson(String(path));
        if (raw === undefined) return false;
        this.possibleLevels = null;
        for (const location of readLocations(raw)) {
          this.locations.push(location);
          if (!this.locationsById.has(location.id)) {
            this.locationsById.set(location.id, location);
          }
          for (const section of location.sections) {
            if (!this.sectionsById.has(section.id)) {
              this.sectionsById.set(section.id, section);
            }
          }
        }
        this.touch();
        return true;
      },
      addLayouts: (path: unknown): boolean => {
        const raw: JsonValue | undefined = this.readJson(String(path));
        if (!isObject(raw)) return false;
        Object.assign(this.layouts, raw);
        return true;
      },
      addClasses: (path: unknown): boolean => {
        const raw: JsonValue | undefined = this.readJson(String(path));
        if (!isObject(raw)) return false;
        Object.assign(this.classes, raw);
        return true;
      },
      find: (code: unknown): string | undefined => {
        const text: string = String(code);
        if (text.startsWith("@")) {
          const path: string = text.slice(1);
          const section: SectionNode | undefined = this.findSection(path);
          if (section) return `section:${section.id}`;
          const location: LocationNode | undefined = this.findLocation(path);
          return location ? `location:${location.id}` : undefined;
        }
        const item: JsonItem | undefined = this.findItem(text);
        return item ? `item:${String(item.id)}` : undefined;
      },
      get: (kind: unknown, id: unknown, property: unknown): JsonValue | undefined =>
        this.getProperty(String(kind), String(id), String(property)),
      set: (kind: unknown, id: unknown, property: unknown, value: JsonValue): void => {
        this.setProperty(String(kind), String(id), String(property), value);
      },
      count: (code: unknown): number => {
        let count: number = 0;
        for (const item of this.items) count += providedCount(item, String(code));
        return count;
      },
      newLuaItem: (): number => {
        this.luaItemCount += 1;
        this.touch();
        return this.items.length + this.luaItemCount;
      },
      luaChanged: (): void => {
        this.changedCodes.add("*");
        this.touch();
      },
      apGet: (keys: JsonValue): void => {
        this.events.get(asArray(keys).map((key: JsonValue): string => asString(key)));
      },
      apNotify: (keys: JsonValue): void => {
        this.events.notify(asArray(keys).map((key: JsonValue): string => asString(key)));
      },
      playerAlias: (slot: number): string =>
        this.players.find((player: ApPlayer): boolean => player.slot === slot)?.alias ?? "",
      playerGame: (slot: number): string =>
        this.players.find((player: ApPlayer): boolean => player.slot === slot)?.game ?? "",
      itemName: (id: number): string => this.itemNames[id] ?? "",
      locationName: (id: number): string => this.locationNames[id] ?? "",
    };
  }

  private getProperty(kind: string, id: string, property: string): JsonValue | undefined {
    if (kind === "item") {
      const item: JsonItem | undefined = this.items[Number(id) - 1];
      return item ? getItemProperty(item, property) : undefined;
    }
    if (kind === "section") {
      const section: SectionNode | undefined = this.sectionsById.get(id);
      if (!section) return undefined;
      switch (property) {
        case "ChestCount":
          return section.total;
        case "AvailableChestCount":
          return section.left;
        case "AccessibilityLevel":
          return section.left === 0 ? LEVEL.Cleared : this.sectionLevel(section);
        case "FullID":
          return section.id;
        case "Name":
          return section.name;
        case "Highlight":
          return this.highlights.get(section.id) ?? 0;
        default:
          return undefined;
      }
    }
    const location: LocationNode | undefined = this.locationsById.get(id);
    if (!location) return undefined;
    switch (property) {
      case "AccessibilityLevel":
        return this.locationLevel(location);
      case "Name":
        return location.name;
      case "FullID":
        return location.id;
      default:
        return undefined;
    }
  }

  private setProperty(kind: string, id: string, property: string, value: JsonValue): void {
    if (kind === "item") {
      const item: JsonItem | undefined = this.items[Number(id) - 1];
      if (item && setItemProperty(item, property, value)) this.itemChanged(item);
      return;
    }
    if (kind !== "section") return;
    const section: SectionNode | undefined = this.sectionsById.get(id);
    if (!section) return;
    if (property === "AvailableChestCount") {
      const left: number = Math.min(Math.max(Math.trunc(asNumber(value, 0)), 0), section.total);
      if (left === section.left) return;
      section.left = left;
      this.changedSections.add(section.id);
      this.touch();
    } else if (property === "Highlight") {
      this.highlights.set(section.id, asNumber(value, 0));
      this.dirty = true;
    }
  }
}

/** One color for a location from its sections that are left. */
export function pinLevel(sections: SectionView[]): Level {
  const open: SectionView[] = sections.filter((section: SectionView): boolean => section.left > 0);
  if (open.length === 0) return LEVEL.Cleared;
  const levels: Level[] = open.map((section: SectionView): Level => section.level);
  const all = (test: (level: Level) => boolean): boolean => levels.every(test);
  const any = (test: (level: Level) => boolean): boolean => levels.some(test);
  if (all((level: Level): boolean => level >= LEVEL.Normal)) return LEVEL.Normal;
  if (any((level: Level): boolean => level >= LEVEL.Normal)) return LEVEL.Partial;
  if (all((level: Level): boolean => level >= LEVEL.SequenceBreak)) return LEVEL.SequenceBreak;
  if (any((level: Level): boolean => level >= LEVEL.SequenceBreak)) return LEVEL.Partial;
  if (any((level: Level): boolean => level === LEVEL.Inspect)) return LEVEL.Inspect;
  return LEVEL.None;
}
