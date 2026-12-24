/**
 * What people choose about how the website looks. The styles only look at the page's root
 * element, so that a script can put the choice there before anything is drawn. Otherwise,
 * every refresh would start with the usual look.
 */

/** Where the choices are saved. The script reads them too. */
export const GLASS_STORAGE = "archipelago-hint:glass";
export const ACCENT_STORAGE = "archipelago-hint:accent";

export type Accent =
  | "blue"
  | "indigo"
  | "violet"
  | "grape"
  | "pink"
  | "red"
  | "orange"
  | "green"
  | "teal"
  | "cyan";

/**
 * The colors of Mantine to choose from, for buttons, switches and links.
 * The usual one comes first.
 */
export const ACCENTS: readonly Accent[] = [
  "blue",
  "indigo",
  "violet",
  "grape",
  "pink",
  "red",
  "orange",
  "green",
  "teal",
  "cyan",
];
export const USUAL_ACCENT: Accent = "blue";

/** White text is hard to read on the usual shade of these, so they get a darker one. */
const BRIGHT: ReadonlySet<Accent> = new Set<Accent>([
  "orange",
  "green",
  "teal",
  "cyan",
]);
const SHADES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const DARKER_SHADES: readonly number[] = [0, 1, 2, 3, 4, 5, 8, 9, 8, 9];

export const isAccent = (value: unknown): value is Accent =>
  ACCENTS.some((accent: Accent): boolean => accent === value);

const accentRule = (accent: Accent): string => {
  const shades = BRIGHT.has(accent) ? DARKER_SHADES : SHADES;
  const variables: string = shades
    .map(
      (shade: number, index: number): string =>
        `--accent-${String(index)}:var(--mantine-color-${accent}-${String(shade)})`,
    )
    .join(";");
  const root =
    accent === USUAL_ACCENT ? ":root" : `:root[data-accent="${accent}"]`;
  return `${root}{${variables}}`;
};

/** The shades of the theme's own color, see theme.ts. */
export const ACCENT_STYLES: string = ACCENTS.map(accentRule).join("\n");

/** For the page's head. The server doesn't know what the browser has saved. */
export const LOOK_SCRIPT: string = `(function(){
function read(name){try{return JSON.parse(localStorage.getItem(name)).state}catch{return null}}
var root=document.documentElement.dataset,glass=read("${GLASS_STORAGE}"),accent=read("${ACCENT_STORAGE}");
if(glass&&glass.glass===true)root.glass="on";
if(accent&&${JSON.stringify(ACCENTS)}.includes(accent.accent))root.accent=accent.accent;
})()`;

export function showGlass(isOn: boolean): void {
  const { dataset }: HTMLElement = document.documentElement;
  if (isOn) dataset.glass = "on";
  else delete dataset.glass;
}

export function showAccent(accent: Accent): void {
  document.documentElement.dataset.accent = accent;
}
