import type { Player } from "archipelago.js";

/**
 * Colours for the players, as [light mode, dark mode] pairs. They avoid
 * the hues used for items, traps, locations and entrances, differ from each
 * other, and have a contrast of at least 4.5:1 on the page.
 * Ordered so that small rooms get the most distinct ones.
 */
const PLAYER_COLORS: readonly (readonly [light: string, dark: string])[] = [
  ["#b44f00", "#e66700"], // orange
  ["#645992", "#b9a9fe"], // lavender
  ["#81712d", "#c8b873"], // sand
  ["#318267", "#2fa984"], // teal
  ["#612d03", "#d29570"], // brown
  ["#176d8b", "#6b9aaf"], // slate
  ["#513049", "#aa85a0"], // mauve
  ["#194735", "#a5f1ce"], // mint
  ["#5f4f00", "#a8912c"], // mustard
  ["#815849", "#feb79e"], // peach
  ["#7f256e", "#fcace8"], // light orchid
  ["#a8488d", "#d75eb4"], // orchid
  ["#c2255c", "#f783ac"], // pink
];

type Slot = Pick<Player, "slot">;

/**
 * The CSS colour of a player. It depends only on their slot in the room, so
 * everyone sees the same colours, whoever they are logged in as. Rooms with
 * more players than colours reuse them.
 */
export function playerColor(player: Slot): string {
  // Slots start at 1.
  const count: number = PLAYER_COLORS.length;
  const [light, dark]: readonly [string, string] = PLAYER_COLORS[
    (((player.slot - 1) % count) + count) % count
  ] ?? ["inherit", "inherit"];
  return `light-dark(${light}, ${dark})`;
}
