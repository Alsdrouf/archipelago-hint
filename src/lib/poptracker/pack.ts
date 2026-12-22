import { strFromU8, unzipSync, type Unzipped } from "fflate";

import { asString, isObject, parseLenientJson } from "@/lib/poptracker/json";
import type { JsonValue, Manifest } from "@/lib/poptracker/types";

const TEXT_FILE: RegExp = /\.(json|jsonc|lua)$/i;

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

/** Opens a pack's zip. The pack can sit in a folder inside the zip. */
export function openPack(bytes: Uint8Array): Pack {
  let files: Unzipped;
  try {
    files = unzipSync(bytes, {
      // Leaves out what a pack doesn't need, such as Git history and Photoshop files.
      filter: ({ name }: { name: string }): boolean =>
        !name.endsWith("/") &&
        !/(^|\/)\.git\//.test(name) &&
        (TEXT_FILE.test(name) || imageType(name) !== undefined),
    });
  } catch {
    throw new Error("This file isn't a zip.");
  }

  const manifests: string[] = Object.keys(files)
    .filter((name: string): boolean => /(^|\/)manifest\.json$/i.test(name))
    .sort((a: string, b: string): number => a.split("/").length - b.split("/").length);
  const manifestPath: string | undefined = manifests[0];
  if (manifestPath === undefined) {
    throw new Error("This zip has no manifest.json, so it isn't a PopTracker pack.");
  }
  const prefix: string = manifestPath.slice(0, manifestPath.length - "manifest.json".length);

  const texts: Record<string, string> = {};
  const images: Map<string, Uint8Array> = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(files)) {
    if (!name.startsWith(prefix)) continue;
    const path: string = name.slice(prefix.length);
    if (TEXT_FILE.test(path)) texts[path] = strFromU8(data);
    else images.set(path.toLowerCase(), data);
  }
  if (!Object.keys(texts).some((path: string): boolean => /(^|\/)scripts\/init\.lua$/i.test(path))) {
    throw new Error("This pack has no scripts/init.lua.");
  }

  let manifest: Manifest;
  try {
    manifest = readManifest(parseLenientJson(texts[manifestPath.slice(prefix.length)] ?? ""));
  } catch (error: unknown) {
    throw new Error(`Couldn't read manifest.json: ${String(error)}`);
  }

  const urls: Map<string, string | null> = new Map<string, string | null>();
  const urlFor = (path: string): string | null => {
    const key: string = path.toLowerCase();
    const known: string | null | undefined = urls.get(key);
    if (known !== undefined) return known;
    const data: Uint8Array | undefined = images.get(key);
    const type: string | undefined = imageType(key);
    const url: string | null =
      data && type ? URL.createObjectURL(new Blob([data.slice()], { type })) : null;
    urls.set(key, url);
    return url;
  };

  return {
    manifest,
    texts,
    imageUrl: (path: string, variant: string): string | null => {
      const normal: string = path.replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "");
      // A variant's own folder comes first, as in PopTracker.
      return (variant === "" ? null : urlFor(`${variant}/${normal}`)) ?? urlFor(normal);
    },
    close: (): void => {
      for (const url of urls.values()) if (url !== null) URL.revokeObjectURL(url);
      urls.clear();
    },
  };
}
