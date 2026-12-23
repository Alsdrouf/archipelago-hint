/** Windows doesn't allow these in the name of a file. */
const NOT_IN_NAMES: RegExp = /[\\/:*?"<>|]/g;

/** Saves the settings of a game, under the player's name like Archipelago does. */
export function downloadYaml(player: string, yaml: string): void {
  const name: string = player.replace(NOT_IN_NAMES, "_").trim() || "settings";
  const address: string = URL.createObjectURL(
    new Blob([yaml], { type: "application/yaml" }),
  );
  const link: HTMLAnchorElement = document.createElement("a");
  link.href = address;
  link.download = `${name}.yaml`;
  link.click();
  // The browser has started by then.
  setTimeout((): void => URL.revokeObjectURL(address), 1000);
}
