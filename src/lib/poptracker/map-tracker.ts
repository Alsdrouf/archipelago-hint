import { parseLenientJson } from "@/lib/poptracker/json";
import {
  readLocations,
  readMaps,
  type LocationNode,
  type MapPlace,
  type SectionNode,
} from "@/lib/poptracker/locations";
import { legendFor, PLAIN_LEGEND } from "@/lib/poptracker/legend";
import { pinMark } from "@/lib/poptracker/marks";
import { pinLevel, type ConnectInfo, type TrackerRuntime } from "@/lib/poptracker/tracker";
import {
  LEVEL,
  type ApHint,
  type Level,
  type MapView,
  type PackLayout,
  type PinView,
  type Reach,
  type RulesStatus,
  type SectionHint,
  type SectionView,
  type TrackerState,
  type WorldMap,
} from "@/lib/poptracker/types";

/** Universal Tracker's sizes for maps that don't set their own. */
const DEFAULT_SIZE: number = 65;
const DEFAULT_BORDER: number = 8;

/** Hinted checks first, then reachable ones, done ones last: there can be hundreds. */
function rank({ left, level, hints }: SectionView): number {
  if (left === 0) return LEVEL.Cleared + 1;
  return hints.length > 0 ? -1 : LEVEL.Cleared - level;
}

/**
 * Shows a Universal Tracker map. Its sections are named after Archipelago
 * locations, so the room alone tells what's done. What's reachable comes from
 * the world's own rules, once they run.
 */
/**
 * One level for a place with only entrances, as Universal Tracker picks it: an
 * entrance to explore comes first, then anything that isn't plainly reachable.
 */
function entranceLevel(sections: readonly SectionView[]): Level {
  const has = (level: Level): boolean =>
    sections.some((section: SectionView): boolean => section.level === level);
  const canExplore: boolean = sections.some(
    ({ level, leadsTo }: SectionView): boolean => level === LEVEL.Normal && leadsTo === "",
  );
  if (canExplore) return LEVEL.Normal;
  if (has(LEVEL.SequenceBreak)) return LEVEL.SequenceBreak;
  return has(LEVEL.None) ? LEVEL.None : LEVEL.Normal;
}

export class MapTracker implements TrackerRuntime {
  private readonly maps: Map<string, MapView>;
  private readonly locations: LocationNode[];
  private readonly names: ReadonlyMap<string, number>;
  /** The player's locations in this room, by name. */
  private ids: Map<string, number> = new Map<string, number>();
  private roomIds: Set<number> = new Set<number>();
  private checked: Set<number> = new Set<number>();
  private hints: Map<number, SectionHint[]> = new Map<number, SectionHint[]>();
  private reach: Map<number, Level> | null = null;
  private entrances: Reach["entrances"] = {};
  private firstMap: string = "";
  private canGlitch: boolean = false;
  private rules: RulesStatus = "loading";
  private rulesError: string = "";
  private dirty: boolean = true;

  constructor({ maps, locations, names }: WorldMap) {
    this.maps = new Map<string, MapView>(
      maps
        .flatMap((text: string): MapView[] =>
          readMaps(parseLenientJson(text), DEFAULT_SIZE, DEFAULT_BORDER),
        )
        .map((map: MapView): [string, MapView] => [map.name, map]),
    );
    this.locations = locations.flatMap((text: string): LocationNode[] =>
      readLocations(parseLenientJson(text)),
    );
    this.names = new Map<string, number>(Object.entries(names));
  }

  close(): void {
    // Nothing to free.
  }

  layout(): PackLayout {
    return {
      maps: [...this.maps.values()],
      layouts: { tracker_default: { type: "map" } },
      classes: {},
    };
  }

  takeDirty(): boolean {
    const dirty: boolean = this.dirty;
    this.dirty = false;
    return dirty;
  }

  connect({ checked, missing, locationNames }: ConnectInfo): void {
    this.checked = new Set<number>(checked);
    this.roomIds = new Set<number>([...checked, ...missing]);
    this.ids = new Map<string, number>();
    for (const id of this.roomIds) {
      const name: string | undefined = locationNames[id];
      if (name !== undefined) this.ids.set(name, id);
    }
    this.dirty = true;
  }

  check(ids: number[]): void {
    for (const id of ids) this.checked.add(id);
    this.dirty = true;
  }

  setHints(hints: ApHint[]): void {
    this.hints = new Map<number, SectionHint[]>();
    for (const { location, ...hint } of hints) {
      this.hints.set(location, [...(this.hints.get(location) ?? []), hint]);
    }
    this.dirty = true;
  }

  /** Takes what the world's rules allow. */
  setReach({ normal, glitched, entrances, canGlitch, map }: Reach): void {
    this.entrances = entrances;
    this.canGlitch = canGlitch;
    this.firstMap = [...this.maps.keys()][map] ?? "";
    this.reach = new Map<number, Level>([
      ...glitched.map((id: number): [number, Level] => [id, LEVEL.SequenceBreak]),
      ...normal.map((id: number): [number, Level] => [id, LEVEL.Normal]),
    ]);
    this.rules = "ready";
    this.dirty = true;
  }

  /** Shows only what's done, when the rules can't run. */
  failRules(message: string): void {
    this.reach = null;
    this.entrances = {};
    this.rules = "unavailable";
    this.rulesError = message;
    this.dirty = true;
  }

  // The map itself has nothing to do with these.
  receive(): void {}
  retrieved(): void {}
  setReply(): void {}
  click(): void {}

  state(): TrackerState {
    const pins: PinView[] = [];
    this.locations.forEach((location: LocationNode, locationIndex: number): void => {
      const sections: SectionView[] = location.sections
        .map((section: SectionNode): SectionView | null => this.sectionView(section))
        .filter((section: SectionView | null): section is SectionView => section !== null)
        .sort((a: SectionView, b: SectionView): number => rank(a) - rank(b));
      if (sections.length === 0) return;
      // Entrances only decide the color where there are no checks.
      const checks: SectionView[] = sections.filter(
        ({ leadsTo }: SectionView): boolean => leadsTo === null,
      );
      const left: number = checks.filter(
        (section: SectionView): boolean => section.left > 0,
      ).length;
      const isEntrance: boolean = checks.length === 0;
      location.places.forEach((place: MapPlace, index: number): void => {
        const map: MapView | undefined = this.maps.get(place.map);
        if (!map) return;
        pins.push({
          // Worlds use the same name for a location on several maps.
          key: `${String(locationIndex)}#${String(index)}`,
          location: location.name,
          map: place.map,
          x: place.x,
          y: place.y,
          size: place.size ?? map.locationSize,
          border: place.border ?? map.borderThickness,
          shape: isEntrance ? "diamond" : (place.shape ?? map.shape),
          level:
            this.reach || (!isEntrance && left === 0)
              ? (isEntrance ? entranceLevel(sections) : pinLevel(checks))
              : LEVEL.Unknown,
          left,
          mark: pinMark(sections),
          sections,
        });
      });
    });
    return {
      items: [],
      codes: {},
      pins,
      legend: this.reach
        ? legendFor(pins, {
            none: true,
            inspect: false,
            sequenceBreak: this.canGlitch,
            hints: true,
          })
        : PLAIN_LEGEND,
      noMatch: this.roomIds.size > 0 && pins.length === 0,
      firstMap: this.firstMap,
      rules: this.rules,
      rulesError: this.rulesError,
    };
  }

  /** Null for events and for what isn't in this room. */
  private sectionView(section: SectionNode): SectionView | null {
    const mapped: number | undefined = this.names.get(`${section.location.name}/${section.name}`);
    const id: number | undefined =
      mapped !== undefined && this.roomIds.has(mapped) ? mapped : this.ids.get(section.name);
    if (id === undefined) return this.entranceView(section);
    const isDone: boolean = this.checked.has(id);
    return {
      id: section.id,
      name: section.name,
      total: 1,
      left: isDone ? 0 : 1,
      level: isDone ? LEVEL.Cleared : this.reach ? (this.reach.get(id) ?? LEVEL.None) : LEVEL.Unknown,
      image: null,
      hosted: [],
      hints: this.hints.get(id) ?? [],
      highlight: 0,
      leadsTo: null,
    };
  }

  private entranceView({ id, name }: SectionNode): SectionView | null {
    const entrance: Reach["entrances"][string] | undefined = this.entrances[name];
    if (!entrance) return null;
    const [level, region] = entrance;
    return {
      id,
      name,
      total: 1,
      left: 1,
      level: level === 1 ? LEVEL.Normal : level === 2 ? LEVEL.SequenceBreak : LEVEL.None,
      image: null,
      hosted: [],
      hints: [],
      highlight: 0,
      leadsTo: region,
    };
  }
}
