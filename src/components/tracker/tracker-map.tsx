"use client";

import {
  Box,
  Group,
  Image,
  Popover,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  useState,
  type PointerEvent,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import {
  KNOWN_ENTRANCE_LOOK,
  LEVEL_LOOKS,
  type LevelLook,
  PackPicture,
  TrackerItem,
  useTrackerContext,
  type TrackerContextValue,
} from "@/components/tracker/tracker-parts";
import { hintMark, type HintMarkKind } from "@/lib/poptracker/marks";
import {
  LEVEL,
  type ItemView,
  type Level,
  type MapView,
  type PinView,
  type SectionHint,
  type SectionView,
} from "@/lib/poptracker/types";
import type { ItemKind } from "@/lib/server-feed";
import { useTrackerSettings } from "@/lib/tracker-settings";

const ITEM_KINDS: readonly ItemKind[] = [
  "progression",
  "useful",
  "filler",
  "trap",
];

type MarkLook = { label: string; color: string; outline: string };

const DARK_OUTLINE: string = "drop-shadow(0 0 1px rgba(0, 0, 0, 0.9))";
/** A thin edge on each side, since a glow blurs a small star's shape. */
const LIGHT_OUTLINE: string = ["0.5px 0", "-0.5px 0", "0 0.5px", "0 -0.5px"]
  .map((offset: string): string => `drop-shadow(${offset} 0 white)`)
  .join(" ");

/** Priority uses the app's yellow ★ for priority hints, while it can be reached. */
const MARK_LOOKS: Record<HintMarkKind, MarkLook> = {
  hint: {
    label: "Hinted",
    color: "var(--mantine-color-gray-0)",
    outline: DARK_OUTLINE,
  },
  "hint-blocked": {
    label: "Hinted, not reachable",
    color: "var(--mantine-color-black)",
    outline: LIGHT_OUTLINE,
  },
  priority: {
    label: "Priority hint",
    color: "var(--mantine-color-yellow-4)",
    outline: DARK_OUTLINE,
  },
  "priority-blocked": {
    label: "Priority hint, not reachable",
    color: "var(--mantine-color-grape-5)",
    outline: DARK_OUTLINE,
  },
};

const MARK_LEGEND: readonly HintMarkKind[] = [
  "hint",
  "hint-blocked",
  "priority",
  "priority-blocked",
];
const PLAIN_MARK_LEGEND: readonly HintMarkKind[] = ["hint", "priority"];

function HintMark({
  size,
  mark,
}: {
  size: number | string;
  mark: HintMarkKind;
}): ReactElement {
  const { color, outline }: MarkLook = MARK_LOOKS[mark];
  return (
    // The outline sits on a wrapper, since the clipped star would cut it off.
    <Box
      component="span"
      w={size}
      h={size}
      style={{
        flex: "none",
        display: "inline-block",
        lineHeight: 0,
        filter: outline,
      }}
    >
      <Box
        component="span"
        w="100%"
        h="100%"
        bg={color}
        style={{
          display: "block",
          clipPath:
            "polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)",
        }}
      />
    </Box>
  );
}

function HintLine({
  hint,
  level,
}: {
  hint: SectionHint;
  level: Level;
}): ReactElement {
  const kind: ItemKind | undefined = ITEM_KINDS.find(
    (known: ItemKind): boolean => known === hint.kind,
  );
  return (
    <Group gap={6} wrap="nowrap" pl={18}>
      <HintMark size={12} mark={hintMark(hint.priority, level)} />
      <Text size="xs">
        <ColoredPart kind={kind ?? "text"} text={hint.item} /> for{" "}
        {hint.receiver}
      </Text>
    </Group>
  );
}

type Size = { width: number; height: number };

function levelLook(level: Level, sections: readonly SectionView[]): LevelLook {
  const isKnown: boolean = sections.every(
    ({ level: own, leadsTo }: SectionView): boolean =>
      leadsTo !== null && (leadsTo !== "" || own !== LEVEL.Normal),
  );
  return isKnown && level === LEVEL.Normal ? KNOWN_ENTRANCE_LOOK : LEVEL_LOOKS[level];
}

function LevelDot({
  look,
  size = 10,
}: {
  look: LevelLook;
  size?: number;
}): ReactElement {
  return (
    <Box
      w={size}
      h={size}
      bg={look.color}
      style={{
        flex: "none",
        borderRadius: 2,
        border: "1px solid rgba(0,0,0,.6)",
      }}
    />
  );
}

function SectionRow({ section }: { section: SectionView }): ReactElement {
  const { state }: TrackerContextValue = useTrackerContext();
  const look: LevelLook = levelLook(section.level, [section]);
  const hosted: ItemView[] = section.hosted
    .map((id: number): ItemView | undefined => state.items[id - 1])
    .filter(
      (item: ItemView | undefined): item is ItemView => item !== undefined,
    );
  return (
    <Stack gap={2}>
      <Group gap="xs" wrap="nowrap">
        <LevelDot look={look} />
        {section.image && (
          <Box w={20} h={20} style={{ flex: "none" }}>
            <PackPicture image={section.image} />
          </Box>
        )}
        <Text
          size="sm"
          style={{ flex: 1 }}
          c={section.left === 0 ? "dimmed" : undefined}
        >
          {section.name || "Checks"}
        </Text>
        {hosted.map((item: ItemView): ReactElement => (
          <TrackerItem key={item.id} item={item} width={24} height={24} />
        ))}
        {section.total > 1 && (
          <Text size="xs" c="dimmed">
            {section.left} / {section.total} left
          </Text>
        )}
        <Text size="xs" c="dimmed" w={110} ta="right">
          {look.label}
        </Text>
      </Group>
      {section.leadsTo !== null && section.leadsTo !== "" && (
        <Text size="xs" c="dimmed" pl={18}>
          Leads to {section.leadsTo}
        </Text>
      )}
      {section.left > 0 &&
        section.hints.map((hint: SectionHint, index: number): ReactElement => (
          // A section's hints only change all together.
          <HintLine key={index} hint={hint} level={section.level} />
        ))}
    </Stack>
  );
}

function percent(value: number, of: number): string {
  return `${String((value / of) * 100)}%`;
}

/** The star on a pin's top right corner, apart from it so no other pin covers it. */
function PinStar({ pin, map }: { pin: PinView; map: Size }): ReactElement | null {
  if (pin.mark === "none") return null;
  const outer: number = pin.size + pin.border * 2;
  const size: number = outer * 0.75;
  // A diamond has no corner there, so its star sits closer.
  const offset: number = outer * (pin.shape === "diamond" ? 0.35 : 0.55);
  return (
    <Box
      pos="absolute"
      left={percent(pin.x + offset - size / 2, map.width)}
      top={percent(pin.y - offset - size / 2, map.height)}
      w={percent(size, map.width)}
      style={{ aspectRatio: "1", lineHeight: 0, pointerEvents: "none" }}
    >
      <HintMark size="100%" mark={pin.mark} />
    </Box>
  );
}

/** Its details show while the mouse is on it, and stay open after a click. */
function Pin({ pin, map }: { pin: PinView; map: Size }): ReactElement {
  const detailsOnHover: boolean = useTrackerSettings(
    (settings): boolean => settings.detailsOnHover,
  );
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [isKept, setIsKept] = useState<boolean>(false);
  const close = (): void => {
    setIsHovered(false);
    setIsKept(false);
  };
  const isEntrance: boolean = pin.sections.every(
    ({ leadsTo }: SectionView): boolean => leadsTo !== null,
  );
  const look: LevelLook = levelLook(pin.level, pin.sections);
  const outer: number = pin.size + pin.border * 2;
  return (
    <Popover
      position="bottom"
      withArrow
      shadow="md"
      width={360}
      opened={isKept || (detailsOnHover && isHovered)}
      onChange={(opened: boolean): void => {
        if (!opened) close();
      }}
    >
      <Popover.Target>
        <UnstyledButton
          aria-label={`${pin.location}: ${look.label}`}
          onClick={(): void => {
            if (isKept) close();
            else setIsKept(true);
          }}
          onPointerEnter={(event: PointerEvent): void => {
            // A finger only taps.
            if (event.pointerType === "mouse") setIsHovered(true);
          }}
          onPointerLeave={(): void => setIsHovered(false)}
          title={detailsOnHover ? undefined : `${pin.location} (${isEntrance ? "entrance" : `${String(pin.left)} left`}${pin.mark === "none" ? "" : `, ${MARK_LOOKS[pin.mark].label.toLowerCase()}`})`}
          pos="absolute"
          left={percent(pin.x - outer / 2, map.width)}
          top={percent(pin.y - outer / 2, map.height)}
          w={percent(outer, map.width)}
          __vars={{
            "--split-angle": pin.shape === "diamond" ? "90deg" : undefined,
          }}
          style={{
            aspectRatio: "1",
            background: look.color,
            border: "2px solid rgba(0,0,0,.75)",
            transform:
              pin.shape === "diamond" ? "rotate(45deg) scale(0.71)" : undefined,
          }}
        />
      </Popover.Target>
      <Popover.Dropdown
        // Until it's kept open, the mouse goes through to the pins under it.
        style={{ pointerEvents: isKept ? undefined : "none" }}
      >
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap">
            <LevelDot look={look} size={12} />
            <Text fw={600}>{pin.location}</Text>
          </Group>
          <ScrollArea.Autosize mah={360} type="auto" offsetScrollbars="present">
            <Stack gap="xs">
              {pin.sections.map((section: SectionView): ReactElement => (
                <SectionRow key={section.id} section={section} />
              ))}
            </Stack>
          </ScrollArea.Autosize>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Room for every pin, for a map without its picture. */
function pinArea(pins: PinView[]): Size {
  const edge = (of: (pin: PinView) => number): number =>
    Math.max(
      320,
      ...pins.map((pin: PinView): number => of(pin) + pin.size + pin.border),
    );
  return {
    width: edge((pin: PinView): number => pin.x),
    height: edge((pin: PinView): number => pin.y),
  };
}

function OneMap({ map }: { map: MapView }): ReactElement {
  const { state, imageUrl }: TrackerContextValue = useTrackerContext();
  const [imageSize, setImageSize] = useState<Size | null>(null);
  const url: string | null = imageUrl(map.image);
  const pins: PinView[] = state.pins.filter(
    (pin: PinView): boolean => pin.map === map.name,
  );
  if (url === null && pins.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No picture and no checks for the map {map.name}.
      </Text>
    );
  }
  const size: Size | null = url === null ? pinArea(pins) : imageSize;
  return (
    <Box
      pos="relative"
      // Without a picture, nothing else gives the map its width.
      w={url === null ? size?.width : undefined}
      maw={url === null ? "100%" : size?.width}
      miw={320}
    >
      {url === null ? (
        <Box
          bg="var(--mantine-color-default-hover)"
          style={{
            aspectRatio: size ? `${String(size.width)} / ${String(size.height)}` : undefined,
            borderRadius: "var(--mantine-radius-sm)",
          }}
        />
      ) : (
        <Image
          src={url}
          alt={map.name}
          draggable={false}
          w="100%"
          onLoad={(event: SyntheticEvent<HTMLImageElement>): void => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            setImageSize({ width: naturalWidth, height: naturalHeight });
          }}
        />
      )}
      {size &&
        pins.map((pin: PinView): ReactElement => (
          <Pin key={pin.key} pin={pin} map={size} />
        ))}
      {size &&
        pins.map((pin: PinView): ReactElement => (
          <PinStar key={pin.key} pin={pin} map={size} />
        ))}
    </Box>
  );
}

const LEGEND: readonly Level[] = [
  LEVEL.Normal,
  LEVEL.Partial,
  LEVEL.SequenceBreak,
  LEVEL.Inspect,
  LEVEL.None,
  LEVEL.Cleared,
];

/** What a map without rules can tell. */
const PLAIN_LEGEND: readonly Level[] = [LEVEL.Unknown, LEVEL.Cleared];

/** More maps than this don't fit in a row of tabs. */
const MAX_MAP_TABS: number = 8;

/** A layout's map widget: the pack's maps with each location's state. */
export function TrackerMap({ names }: { names: string[] }): ReactElement {
  const { layout, state }: TrackerContextValue = useTrackerContext();
  const maps: MapView[] =
    names.length === 0
      ? layout.maps
      : layout.maps.filter((map: MapView): boolean => names.includes(map.name));
  const [chosen, setChosen] = useState<string>("");
  const shown: MapView | undefined =
    maps.find((map: MapView): boolean => map.name === chosen) ??
    maps.find((map: MapView): boolean => map.name === state.firstMap) ??
    maps[0];
  return (
    <Stack gap="xs">
      {maps.length > MAX_MAP_TABS && (
        <Select
          aria-label="Map"
          w={260}
          searchable
          allowDeselect={false}
          data={maps.map((map: MapView): string => map.name)}
          value={shown?.name ?? null}
          onChange={(name: string | null): void => {
            if (name !== null) setChosen(name);
          }}
        />
      )}
      {maps.length > 1 && maps.length <= MAX_MAP_TABS && (
        <SegmentedControl
          size="xs"
          data={maps.map((map: MapView): string => map.name)}
          value={shown?.name ?? ""}
          onChange={setChosen}
        />
      )}
      {shown && <OneMap key={shown.name} map={shown} />}
      <Group gap="md">
        {(state.rules === "ready" ? MARK_LEGEND : PLAIN_MARK_LEGEND).map(
          (mark: HintMarkKind): ReactElement => (
            <Group key={mark} gap={4} wrap="nowrap">
              <HintMark size={12} mark={mark} />
              <Text size="xs" c="dimmed">
                {MARK_LOOKS[mark].label}
              </Text>
            </Group>
          ),
        )}
        {(state.rules === "ready" ? LEGEND : PLAIN_LEGEND).map((level: Level): ReactElement => (
          <Group key={level} gap={4} wrap="nowrap">
            <LevelDot look={LEVEL_LOOKS[level]} />
            <Text size="xs" c="dimmed">
              {LEVEL_LOOKS[level].label}
            </Text>
          </Group>
        ))}
      </Group>
    </Stack>
  );
}
