import type { JsonObject, JsonValue } from "@/lib/poptracker/types";

/**
 * Reads JSON the way PopTracker does: packs often have comments and
 * trailing commas.
 */
export function parseLenientJson(text: string): JsonValue {
  try {
    // Much faster, for files that are plain JSON.
    return JSON.parse(text) as JsonValue;
  } catch {
    return parseLoosely(text);
  }
}

function parseLoosely(text: string): JsonValue {
  let out: string = "";
  let index: number = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (index < text.length) {
    const char: string = text.charAt(index);
    const next: string | undefined = text[index + 1];
    if (char === '"') {
      // Copies the whole string, so nothing inside it is changed.
      let end: number = index + 1;
      while (end < text.length && text[end] !== '"') {
        end += text[end] === "\\" ? 2 : 1;
      }
      out += text.slice(index, end + 1);
      index = end + 1;
    } else if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
    } else if (char === "/" && next === "*") {
      const end: number = text.indexOf("*/", index + 2);
      index = end === -1 ? text.length : end + 2;
    } else if (char === ",") {
      // Drops a comma that only has spaces or comments before a closing bracket.
      let ahead: number = index + 1;
      for (;;) {
        while (ahead < text.length && /\s/.test(text.charAt(ahead))) ahead += 1;
        if (text.startsWith("//", ahead)) {
          while (ahead < text.length && text[ahead] !== "\n") ahead += 1;
        } else if (text.startsWith("/*", ahead)) {
          const end: number = text.indexOf("*/", ahead + 2);
          ahead = end === -1 ? text.length : end + 2;
        } else break;
      }
      if (text[ahead] !== "}" && text[ahead] !== "]") out += char;
      index += 1;
    } else {
      out += char;
      index += 1;
    }
  }
  return JSON.parse(out) as JsonValue;
}

export function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asArray(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: JsonValue | undefined, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return fallback;
}

export function asNumber(value: JsonValue | undefined, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed: number = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function asBoolean(
  value: JsonValue | undefined,
  fallback: boolean,
): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Splits "a, b,c" into codes. */
export function splitCodes(value: JsonValue | undefined): string[] {
  return asString(value)
    .split(",")
    .map((code: string): string => code.trim())
    .filter((code: string): boolean => code !== "");
}
