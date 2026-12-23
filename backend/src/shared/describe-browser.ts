type Known = readonly (readonly [RegExp, string])[];

// The order matters, as most of them also name the ones after them.
const BROWSERS: Known = [
  [/Edg/, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];
const SYSTEMS: Known = [
  [/Windows/, "Windows"],
  [/Android/, "Android"],
  [/iPhone|iPad/, "iOS"],
  [/Mac OS/, "macOS"],
  [/Linux/, "Linux"],
];

const nameOf = (known: Known, agent: string): string | undefined =>
  known.find(([pattern]): boolean => pattern.test(agent))?.[1];

/** Such as "Firefox on Windows". Programs can claim to be any of them. */
export function describeBrowser(agent: string | null | undefined): string {
  const browser: string | undefined = nameOf(BROWSERS, agent ?? "");
  if (browser === undefined) return "Not a known browser";
  const system: string | undefined = nameOf(SYSTEMS, agent ?? "");
  return system === undefined ? browser : `${browser} on ${system}`;
}
