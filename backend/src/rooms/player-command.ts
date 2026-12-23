import type { PlayerAction } from "../contract.js";

/** As one word for the console, whatever is in it. */
function quote(text: string): string {
  return `"${text.replace(/["\\]/g, "\\$&")}"`;
}

/** What to type in the server's console to do something for a player. */
export function getPlayerCommand(name: string, change: PlayerAction): string {
  switch (change.action) {
    // These take the rest of the line as it is.
    case "release":
      return `/release ${name}`;
    case "collect":
      return `/collect ${name}`;
    case "free-hint":
      return `/free_hint ${name}`;
    case "item":
      return `/send ${quote(name)} ${quote(change.item)}`;
    case "hint":
      return `/hint ${quote(name)} ${quote(change.item)}`;
  }
}
