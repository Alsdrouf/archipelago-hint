import {
  asArray,
  asNumber,
  asString,
  isObject,
  splitCodes,
} from "@/lib/poptracker/json";
import { parseRules, type Rules } from "@/lib/poptracker/rules";
import type {
  JsonObject,
  JsonValue,
  MapShape,
  MapView,
  PackImage,
} from "@/lib/poptracker/types";

/** Where a location is drawn on one map. */
export type MapPlace = {
  map: string;
  x: number;
  y: number;
  size: number | null;
  border: number | null;
  shape: MapShape | null;
  /** Must pass for the place to show. */
  restrict: Rules;
  /** Hides the place when it passes. */
  force: Rules;
};

export type LocationNode = {
  /** The names from the top location down, joined by "/". */
  id: string;
  name: string;
  parent: LocationNode | null;
  /** Another location's name, when the pack moves this one under it. */
  parentName: string;
  access: Rules;
  visibility: Rules;
  opened: PackImage | null;
  unopened: PackImage | null;
  places: MapPlace[];
  sections: SectionNode[];
};

export type SectionNode = {
  id: string;
  name: string;
  location: LocationNode;
  access: Rules;
  visibility: Rules;
  total: number;
  left: number;
  hosted: string[];
  opened: PackImage | null;
  unopened: PackImage | null;
  /** Shows another section in its place. */
  ref: string;
};

function readShape(value: JsonValue | undefined): MapShape | null {
  if (value === "diamond") return "diamond";
  return value === undefined ? null : "rect";
}

function readImage(
  raw: JsonObject,
  key: string,
  inherited: PackImage | null,
): PackImage | null {
  const path: string = asString(raw[key]);
  return path === "" ? inherited : { path, mods: asString(raw[`${key}_mods`]) };
}

function readPlace(raw: JsonValue): MapPlace | null {
  if (!isObject(raw)) return null;
  return {
    map: asString(raw.map),
    x: asNumber(raw.x, 0),
    y: asNumber(raw.y, 0),
    size: raw.size === undefined ? null : asNumber(raw.size, 24),
    border:
      raw.border_thickness === undefined
        ? null
        : asNumber(raw.border_thickness, 2),
    shape: readShape(raw.shape),
    restrict: parseRules(raw.restrict_visibility_rules),
    force: parseRules(raw.force_invisibility_rules),
  };
}

/** Reads a locations file into a flat list, parents before children. */
export function readLocations(
  raw: JsonValue,
  parent: LocationNode | null = null,
  into: LocationNode[] = [],
): LocationNode[] {
  for (const entry of asArray(raw)) {
    if (!isObject(entry)) continue;
    const name: string = asString(entry.name);
    const location: LocationNode = {
      id: parent ? `${parent.id}/${name}` : name,
      name,
      parent,
      parentName: asString(entry.parent),
      access: parseRules(entry.access_rules),
      visibility: parseRules(entry.visibility_rules),
      opened: readImage(entry, "chest_opened_img", parent?.opened ?? null),
      unopened: readImage(entry, "chest_unopened_img", parent?.unopened ?? null),
      places: asArray(entry.map_locations)
        .map(readPlace)
        .filter((place: MapPlace | null): place is MapPlace => place !== null),
      sections: [],
    };
    location.sections = asArray(entry.sections)
      .filter(isObject)
      .map((section: JsonObject): SectionNode => {
        const sectionName: string = asString(section.name);
        const hosted: string[] = splitCodes(section.hosted_item);
        const total: number = asNumber(
          section.item_count,
          hosted.length > 0 ? 0 : 1,
        );
        return {
          id: `${location.id}/${sectionName}`,
          name: sectionName,
          location,
          access: parseRules(section.access_rules),
          visibility: parseRules(section.visibility_rules),
          total,
          left: total,
          hosted,
          opened: readImage(section, "chest_opened_img", location.opened),
          unopened: readImage(section, "chest_unopened_img", location.unopened),
          ref: asString(section.ref),
        };
      });
    into.push(location);
    readLocations(entry.children ?? null, location, into);
  }
  return into;
}

/** Reads a maps file. The sizes are for maps that don't set their own. */
export function readMaps(
  raw: JsonValue,
  defaultSize = 24,
  defaultBorder = 2,
): MapView[] {
  return asArray(raw)
    .filter(isObject)
    .map(
      (map: JsonObject): MapView => ({
        name: asString(map.name),
        image: asString(map.img),
        locationSize: asNumber(map.location_size, defaultSize),
        borderThickness: asNumber(map.location_border_thickness, defaultBorder),
        shape: readShape(map.location_shape) ?? "rect",
      }),
    );
}
