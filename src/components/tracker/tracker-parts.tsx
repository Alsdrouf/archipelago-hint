"use client";

import { Box, Image, Tooltip, UnstyledButton } from "@mantine/core";
import {
  createContext,
  useContext,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
} from "react";

import {
  LEVEL,
  type ClickButton,
  type ItemView,
  type Level,
  type PackImage,
  type PackLayout,
  type TrackerState,
} from "@/lib/poptracker/types";

/** What every part of a pack's layout needs. */
export type TrackerContextValue = {
  layout: PackLayout;
  state: TrackerState;
  imageUrl: (path: string) => string | null;
  click: (item: number, button: ClickButton) => void;
};

const TrackerContext = createContext<TrackerContextValue | null>(null);

export const TrackerProvider = TrackerContext.Provider;

export function useTrackerContext(): TrackerContextValue {
  const value: TrackerContextValue | null = useContext(TrackerContext);
  if (!value) throw new Error("Tracker parts need a TrackerProvider.");
  return value;
}

export type LevelLook = { label: string; color: string };

const REACHABLE: string = "var(--mantine-color-green-6)";
const NOT_REACHABLE: string = "var(--mantine-color-red-7)";

/**
 * Words and a CSS background for each level. Partly reachable is split
 * diagonally; a box that is itself turned sets --split-angle to make up for it.
 */
export const LEVEL_LOOKS: Record<Level, LevelLook> = {
  [LEVEL.Normal]: { label: "Reachable", color: REACHABLE },
  [LEVEL.Unknown]: { label: "Not done", color: "var(--mantine-color-blue-6)" },
  [LEVEL.Partial]: {
    label: "Partly reachable",
    color: `linear-gradient(var(--split-angle, 135deg), ${REACHABLE} 50%, ${NOT_REACHABLE} 50%) border-box`,
  },
  [LEVEL.SequenceBreak]: { label: "Sequence break", color: "var(--mantine-color-yellow-5)" },
  [LEVEL.Inspect]: { label: "Can be looked at", color: "var(--mantine-color-blue-6)" },
  [LEVEL.None]: { label: "Not reachable", color: NOT_REACHABLE },
  [LEVEL.Cleared]: { label: "Done", color: "var(--mantine-color-gray-6)" },
};

/** Entrances that can be reached are grey once it's known where they lead. */
export const KNOWN_ENTRANCE_LOOK: LevelLook = {
  label: "Reachable",
  color: LEVEL_LOOKS[LEVEL.Cleared].color,
};

type Layer = { url: string; filter: string };

/** Turns PopTracker's img_mods into CSS filters and overlay pictures. */
function toLayers(
  image: PackImage,
  imageUrl: (path: string) => string | null,
): Layer[] {
  const base: string | null = imageUrl(image.path);
  if (base === null) return [];
  const first: Layer = { url: base, filter: "" };
  const layers: Layer[] = [first];
  const addFilter = (layer: Layer, mod: string): void => {
    const [name = "", value] = mod.split("|");
    const amount: number = Number(value);
    switch (name.trim().toLowerCase()) {
      case "@disabled":
      case "grey":
      case "gray":
      case "disable":
        layer.filter += " saturate(0) brightness(0.67)";
        break;
      case "dim":
        layer.filter += " brightness(0.5)";
        break;
      case "brightness":
        if (Number.isFinite(amount)) layer.filter += ` brightness(${String(amount)})`;
        break;
      case "saturation":
        if (Number.isFinite(amount)) layer.filter += ` saturate(${String(amount)})`;
        break;
      case "greyscale":
      case "grayscale":
        layer.filter += " saturate(0)";
        break;
    }
  };
  for (const mod of image.mods.split(",")) {
    if (mod.trim() === "") continue;
    if (mod.startsWith("overlay|")) {
      const [, path = "", ...filters] = mod.split("|");
      const url: string | null = imageUrl(path);
      if (url === null) continue;
      const layer: Layer = { url, filter: "" };
      for (const filter of filters) addFilter(layer, filter);
      layers.push(layer);
    } else addFilter(layers.at(-1) ?? first, mod);
  }
  return layers;
}

/** A picture from the pack, with its filters, filling its box. */
export function PackPicture({
  image,
  style,
}: {
  image: PackImage | null;
  style?: CSSProperties;
}): ReactElement | null {
  const { imageUrl }: TrackerContextValue = useTrackerContext();
  if (!image) return null;
  return (
    <Box pos="relative" w="100%" h="100%" style={style}>
      {toLayers(image, imageUrl).map(
        (layer: Layer, index: number): ReactElement => (
          <Image
            // Layers only change together with the picture.
            key={index}
            src={layer.url}
            alt=""
            draggable={false}
            pos="absolute"
            inset={0}
            w="100%"
            h="100%"
            fit="contain"
            style={{ filter: layer.filter || undefined, imageRendering: "pixelated" }}
          />
        ),
      )}
    </Box>
  );
}

/** One item: click to go forward, right click to go back, as in PopTracker. */
export function TrackerItem({
  item,
  width,
  height,
}: {
  item: ItemView;
  width: number;
  height: number;
}): ReactElement {
  const { click }: TrackerContextValue = useTrackerContext();
  const press =
    (button: ClickButton) =>
    (event: MouseEvent): void => {
      event.preventDefault();
      click(item.id, button);
    };
  return (
    <Tooltip label={item.name} disabled={item.name === ""} openDelay={300}>
      <UnstyledButton
        aria-label={item.name}
        pos="relative"
        w={width}
        h={height}
        style={{ flex: "none" }}
        onClick={press("left")}
        onContextMenu={press("right")}
      >
        <PackPicture image={item.image} />
        {item.badge !== "" && (
          <Box
            component="span"
            pos="absolute"
            right={1}
            bottom={0}
            fw={700}
            fz={Math.max(10, Math.round(height / 3.2))}
            lh={1}
            c={item.badgeColor || "white"}
            style={{ textShadow: "0 0 3px black, 0 0 2px black" }}
          >
            {item.badge}
          </Box>
        )}
      </UnstyledButton>
    </Tooltip>
  );
}

/** An item by the code that a layout names, or nothing if the pack lacks it. */
export function TrackerCode({
  code,
  width,
  height,
}: {
  code: string;
  width: number;
  height: number;
}): ReactElement {
  const { state }: TrackerContextValue = useTrackerContext();
  const id: number | undefined = state.codes[code];
  const item: ItemView | undefined = id === undefined ? undefined : state.items[id - 1];
  return item ? (
    <TrackerItem item={item} width={width} height={height} />
  ) : (
    <Box w={width} h={height} style={{ flex: "none" }} />
  );
}
