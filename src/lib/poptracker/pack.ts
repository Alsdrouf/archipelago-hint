import { strFromU8, unzipSync, type Unzipped } from "fflate";

import { asArray, asString, isObject, parseLenientJson } from "@/lib/poptracker/json";
import type { JsonValue, Manifest, WorldMap } from "@/lib/poptracker/types";
import {
  findFile,
  findWorldMap,
  type Archive,
  type FoundWorld,
} from "@/lib/poptracker/ut-world";

const TEXT_FILE: RegExp = /\.(json|jsonc|lua|py)$/i;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  gif: "image/gif",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  bmp: "image/bmp",
};

/** An opened pack: its manifest, its scripts and data, and its pictures. */
export type Pack = {
  manifest: Manifest;
  /** Text files by path from the pack's top folder, for the worker. */
  texts: Record<string, string>;
  /** Set when this is a world's Universal Tracker map, not a PopTracker pack. */
  world: WorldMap | null;
  /** The world's map files or pictures are in another zip. */
  needsPictures: boolean;
  /** A picture's address for the page, or null when the pack hasn't got it. */
  imageUrl: (path: string, variant: string) => string | null;
  /** Frees the pictures' addresses. */
  close: () => void;
};

function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
}

function readManifest(raw: JsonValue): Manifest {
  if (!isObject(raw)) throw new Error("manifest.json isn't a JSON object.");
  const variants: Manifest["variants"] = isObject(raw.variants)
    ? Object.entries(raw.variants).map(
        ([id, variant]: [string, JsonValue]): { id: string; name: string } => ({
          id,
          name: isObject(variant) ? asString(variant.display_name, id) : id,
        }),
      )
    : [];
  return {
    name: asString(raw.name, "PopTracker pack"),
    gameName: asString(raw.game_name),
    version: asString(raw.package_version),
    author: asString(raw.author),
    variants,
  };
}

/** Whether a zip's paths have what a file of this kind needs. */
export type ZipKind = "pack" | "world" | "other";

function kindOf(paths: string[]): ZipKind {
  const has = (pattern: RegExp): boolean =>
    paths.some((path: string): boolean => pattern.test(path));
  if (has(/(^|\/)manifest\.json$/i) && has(/(^|\/)scripts\/init\.lua$/i)) return "pack";
  return has(/(^|\/)__init__\.py$/) ? "world" : "other";
}

function unzip(bytes: Uint8Array, filter: (name: string) => boolean): Unzipped {
  try {
    return unzipSync(bytes, { filter: ({ name }: { name: string }): boolean => filter(name) });
  } catch {
    throw new Error("This file isn't a zip.");
  }
}

/** Tells what a zip is without unpacking it. */
export function readZipKind(bytes: Uint8Array): ZipKind {
  const paths: string[] = [];
  unzip(bytes, (name: string): boolean => {
    paths.push(name);
    return false;
  });
  return kindOf(paths);
}

/** Unpacks a zip without what isn't needed, such as Git history and Photoshop files. */
function readZip(bytes: Uint8Array): Archive {
  return new Map<string, Uint8Array>(
    Object.entries(
      unzip(
        bytes,
        (name: string): boolean =>
          !name.endsWith("/") &&
          !/(^|\/)\.git\//.test(name) &&
          (TEXT_FILE.test(name) || imageType(name) !== undefined),
      ),
    ),
  );
}

type Pictures = {
  url: (path: string) => string | null;
  close: () => void;
};

/** Makes each picture's address once, when it's first shown. */
function createPictures(find: (path: string) => Uint8Array | undefined): Pictures {
  const urls: Map<string, string | null> = new Map<string, string | null>();
  return {
    url: (path: string): string | null => {
      const key: string = path.toLowerCase();
      const known: string | null | undefined = urls.get(key);
      if (known !== undefined) return known;
      const data: Uint8Array | undefined = find(key);
      const type: string | undefined = imageType(key);
      const url: string | null =
        data && type ? URL.createObjectURL(new Blob([data.slice()], { type })) : null;
      urls.set(key, url);
      return url;
    },
    close: (): void => {
      for (const url of urls.values()) if (url !== null) URL.revokeObjectURL(url);
      urls.clear();
    },
  };
}

/**
 * Opens a PopTracker pack's zip, or an .apworld with a Universal Tracker map.
 * "extra" is the zip with a world's map pictures.
 */
export function openPack(bytes: Uint8Array, extra?: Uint8Array): Pack {
  const files: Archive = readZip(bytes);
  switch (kindOf([...files.keys()])) {
    case "pack":
      return openPopTracker(files);
    case "world":
      return openWorld(bytes, files, extra ? readZip(extra) : null);
    case "other":
      throw new Error(
        "This zip is neither a PopTracker pack nor an .apworld. For a world's map pictures, open its .apworld first.",
      );
  }
}

/** The pack can sit in a folder inside the zip. */
function openPopTracker(files: Archive): Pack {
  const manifestPath: string =
    [...files.keys()]
      .filter((name: string): boolean => /(^|\/)manifest\.json$/i.test(name))
      .sort((a: string, b: string): number => a.split("/").length - b.split("/").length)[0] ?? "";
  const prefix: string = manifestPath.slice(0, manifestPath.length - "manifest.json".length);

  const texts: Record<string, string> = {};
  const images: Map<string, Uint8Array> = new Map<string, Uint8Array>();
  for (const [name, data] of files) {
    if (!name.startsWith(prefix)) continue;
    const path: string = name.slice(prefix.length);
    if (TEXT_FILE.test(path)) texts[path] = strFromU8(data);
    else images.set(path.toLowerCase(), data);
  }

  let manifest: Manifest;
  try {
    manifest = readManifest(parseLenientJson(texts[manifestPath.slice(prefix.length)] ?? ""));
  } catch (error: unknown) {
    throw new Error(`Couldn't read manifest.json: ${String(error)}`);
  }

  const pictures: Pictures = createPictures((path: string): Uint8Array | undefined =>
    images.get(path),
  );
  return {
    manifest,
    texts,
    world: null,
    needsPictures: false,
    imageUrl: (path: string, variant: string): string | null => {
      const normal: string = path.replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "");
      // A variant's own folder comes first, as in PopTracker.
      return (
        (variant === "" ? null : pictures.url(`${variant}/${normal}`)) ?? pictures.url(normal)
      );
    },
    close: pictures.close,
  };
}

/** Reads the world's own archipelago.json, which older worlds don't have. */
function readWorldManifest(files: Archive): Manifest {
  const path: string | undefined = findFile(files, "archipelago.json");
  const data: Uint8Array | undefined = path === undefined ? undefined : files.get(path);
  let raw: JsonValue = null;
  try {
    raw = data ? parseLenientJson(strFromU8(data)) : null;
  } catch {
    // The map works without it.
  }
  const info: Record<string, JsonValue> = isObject(raw) ? raw : {};
  const game: string = asString(info.game);
  return {
    name: game === "" ? "Universal Tracker map" : `${game} map`,
    gameName: game,
    version: asString(info.world_version),
    author: asArray(info.authors)
      .map((author: JsonValue): string => asString(author))
      .join(", "),
    variants: [],
  };
}

function openWorld(bytes: Uint8Array, files: Archive, extra: Archive | null): Pack {
  const found: FoundWorld | null = findWorldMap(bytes, files, extra);
  if (!found) throw new Error("This world has no Universal Tracker map.");
  const findPicture = (path: string): Uint8Array | undefined => {
    const inExtra: string | undefined = extra
      ? (findFile(extra, path) ?? findFile(extra, path.slice(path.lastIndexOf("/") + 1)))
      : undefined;
    if (inExtra !== undefined) return extra?.get(inExtra);
    const inWorld: string | undefined =
      findFile(files, `${found.folder}/${path}`) ?? findFile(files, path);
    return inWorld === undefined ? undefined : files.get(inWorld);
  };
  const { maps, locations } = found.map;
  const images: string[] = maps.flatMap((text: string): string[] =>
    asArray(parseLenientJson(text)).map((map: JsonValue): string =>
      isObject(map) ? asString(map.img) : "",
    ),
  );
  const pictures: Pictures = createPictures(findPicture);
  return {
    manifest: readWorldManifest(files),
    texts: {},
    world: found.map,
    needsPictures:
      maps.length === 0 ||
      locations.length === 0 ||
      images.some((path: string): boolean => findPicture(path) === undefined),
    imageUrl: pictures.url,
    close: pictures.close,
  };
}
