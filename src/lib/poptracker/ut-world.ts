import { strFromU8 } from "fflate";

import { asArray, isObject, parseLenientJson } from "@/lib/poptracker/json";
import type { JsonValue, WorldMap } from "@/lib/poptracker/types";

/**
 * Finds the map that an Archipelago world (.apworld) has for Universal Tracker.
 * It uses PopTracker's map and location files, but its rules are the world's
 * own Python code. Here, that code is only searched for file names.
 */

/** A zip's files by path. */
export type Archive = ReadonlyMap<string, Uint8Array>;

const STRING: string = `"[^"\\n]*"|'[^'\\n]*'`;

/** Finds a file by its path, also when the zip has it in a deeper folder. */
export function findFile(archive: Archive, path: string): string | undefined {
  const wanted: string = path
    .replace(/\\/g, "/")
    .replace(/^(\.\/|\/)+/, "")
    .toLowerCase();
  if (wanted === "") return undefined;
  let best: string | undefined;
  for (const name of archive.keys()) {
    const lower: string = name.toLowerCase();
    if (lower === wanted) return name;
    if (
      lower.endsWith(`/${wanted}`) &&
      (best === undefined || name.length < best.length)
    ) {
      best = name;
    }
  }
  return best;
}

function text(archive: Archive, path: string): string {
  const data: Uint8Array | undefined = archive.get(path);
  return data ? strFromU8(data) : "";
}

/** The text values written for a key: "key": "a", key=["a", "b"]. */
function declared(source: string, key: string): string[] {
  const match: RegExpExecArray | null = new RegExp(
    `\\b${key}["']?\\s*[:=]\\s*(\\[[^\\]]*\\]|\\([^)]*\\)|${STRING})`,
  ).exec(source);
  return [...(match?.[1] ?? "").matchAll(new RegExp(STRING, "g"))].map(
    ([quoted]: RegExpExecArray): string => quoted.slice(1, -1),
  );
}

function hasPlaces(raw: JsonValue): boolean {
  return asArray(raw).some(
    (entry: JsonValue): boolean =>
      isObject(entry) &&
      (Array.isArray(entry.map_locations) || hasPlaces(entry.children ?? null)),
  );
}

function hasPictures(raw: JsonValue): boolean {
  return asArray(raw).some(
    (entry: JsonValue): boolean =>
      isObject(entry) &&
      typeof entry.name === "string" &&
      typeof entry.img === "string" &&
      entry.type === undefined,
  );
}

/** Finds files by what's in them, for worlds that build their paths in code. */
function search(
  archive: Archive,
  word: string,
  test: (raw: JsonValue) => boolean,
): string[] {
  return [...archive.keys()]
    .filter((path: string): boolean => /\.jsonc?$/i.test(path))
    .map((path: string): string => text(archive, path))
    .filter((content: string): boolean => {
      if (!content.includes(`"${word}"`)) return false;
      try {
        return test(parseLenientJson(content));
      } catch {
        return false;
      }
    });
}

/** Packs' own section names to location ids, where they are written out. */
function readNames(sources: string[]): Record<string, number> {
  const names: Record<string, number> = {};
  for (const source of sources) {
    for (const [, quoted = "", id] of source.matchAll(
      new RegExp(`(${STRING})\\s*:\\s*(\\d+)\\b`, "g"),
    )) {
      const name: string = quoted.slice(1, -1);
      if (name.includes("/")) names[name] = Number(id);
    }
  }
  return names;
}

/** Archipelago needs the world in one folder at the top of the zip. */
function readModule(world: Archive): string {
  for (const path of world.keys()) {
    const match: RegExpExecArray | null = /^(\w+)\/__init__\.py$/.exec(path);
    if (match) return match[1] ?? "";
  }
  return "";
}

export type FoundWorld = {
  map: WorldMap;
  /** The world's folder with the map, or empty. */
  folder: string;
};

/** Reads a world's map, or null when it has none. "extra" is the map's own zip. */
export function findWorldMap(
  archive: Uint8Array,
  world: Archive,
  extra: Archive | null,
): FoundWorld | null {
  const sources: string[] = [...world.keys()]
    .filter((path: string): boolean => path.endsWith(".py"))
    .map((path: string): string => text(world, path));
  const main: string | undefined =
    sources.find((source: string): boolean =>
      /\bmap_page_(maps|locations)["']?\s*[:=]/.test(source),
    ) ??
    sources.find((source: string): boolean =>
      /\btracker_world\b/.test(source),
    );

  const folder: string = declared(main ?? "", "map_page_folder")[0] ?? "";
  // Without a folder in the world, the files are in the separate zip.
  const archives: Archive[] = (
    folder === "" ? [extra, world] : [world, extra]
  ).filter((archive: Archive | null): archive is Archive => archive !== null);

  const read = (
    key: string,
    word: string,
    test: (raw: JsonValue) => boolean,
  ): string[] => {
    const paths: string[] = declared(main ?? "", key);
    for (const files of archives) {
      const found: string[] = paths
        .map(
          (path: string): string | undefined =>
            findFile(files, `${folder}/${path}`) ?? findFile(files, path),
        )
        .filter((path: string | undefined): path is string => path !== undefined)
        .map((path: string): string => text(files, path));
      if (found.length > 0) return found;
    }
    for (const files of archives) {
      const found: string[] = search(files, word, test);
      if (found.length > 0) return found;
    }
    return [];
  };

  const maps: string[] = read("map_page_maps", "img", hasPictures);
  const locations: string[] = read(
    "map_page_locations",
    "map_locations",
    hasPlaces,
  );
  if (main === undefined && (maps.length === 0 || locations.length === 0)) {
    return null;
  }
  const mapped: string[] = sources.some((source: string): boolean =>
    source.includes("poptracker_name_mapping"),
  )
    ? sources
    : [];
  return {
    map: { maps, locations, names: readNames(mapped), archive, module: readModule(world) },
    folder,
  };
}
