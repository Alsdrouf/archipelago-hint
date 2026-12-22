"use client";

import {
  Box,
  Group,
  Image,
  Popover,
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useState, type ReactElement, type SyntheticEvent } from "react";

import { ColoredPart } from "@/components/colored-part";
import {
  LEVEL_LOOKS,
  PackPicture,
  TrackerItem,
  useTrackerContext,
  type TrackerContextValue,
} from "@/components/tracker/tracker-parts";
import {
  LEVEL,
  type ItemView,
  type Level,
  type MapView,
  type PinMark,
  type PinView,
  type SectionHint,
  type SectionView,
} from "@/lib/poptracker/types";
import type { ItemKind } from "@/lib/server-feed";

const ITEM_KINDS: readonly ItemKind[] = [
  "progression",
  "useful",
  "filler",
  "trap",
];

/** Priority uses the app's yellow ★ for priority hints; other hints are white. */
const MARK_COLORS: Record<Exclude<PinMark, "none">, string> = {
  hint: "var(--mantine-color-gray-0)",
  priority: "var(--mantine-color-yellow-4)",
};

function HintMark({
  size,
  mark,
}: {
  size: number | string;
  mark: Exclude<PinMark, "none">;
}): ReactElement {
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
        filter: "drop-shadow(0 0 1px rgba(0, 0, 0, 0.9))",
      }}
    >
      <Box
        component="span"
        w="100%"
        h="100%"
        bg={MARK_COLORS[mark]}
        style={{
          display: "block",
          clipPath:
            "polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)",
        }}
      />
    </Box>
  );
}

function HintLine({ hint }: { hint: SectionHint }): ReactElement {
  const kind: ItemKind | undefined = ITEM_KINDS.find(
    (known: ItemKind): boolean => known === hint.kind,
  );
  return (
    <Group gap={6} wrap="nowrap" pl={18}>
      <HintMark size={10} mark={hint.priority ? "priority" : "hint"} />
      <Text size="xs">
        <ColoredPart kind={kind ?? "text"} text={hint.item} /> for{" "}
        {hint.receiver}
      </Text>
    </Group>
  );
}

type Size = { width: number; height: number };

function LevelDot({
  level,
  size = 10,
}: {
  level: Level;
  size?: number;
}): ReactElement {
  return (
    <Box
      w={size}
      h={size}
      bg={LEVEL_LOOKS[level].color}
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
  const hosted: ItemView[] = section.hosted
    .map((id: number): ItemView | undefined => state.items[id - 1])
    .filter(
      (item: ItemView | undefined): item is ItemView => item !== undefined,
    );
  return (
    <Stack gap={2}>
      <Group gap="xs" wrap="nowrap">
        <LevelDot level={section.level} />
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
          {LEVEL_LOOKS[section.level].label}
        </Text>
      </Group>
      {section.left > 0 &&
        section.hints.map((hint: SectionHint, index: number): ReactElement => (
          // A section's hints only change all together.
          <HintLine key={index} hint={hint} />
        ))}
    </Stack>
  );
}

function Pin({ pin, map }: { pin: PinView; map: Size }): ReactElement {
  const outer: number = pin.size + pin.border * 2;
  const percent = (value: number, of: number): string =>
    `${String((value / of) * 100)}%`;
  return (
    <Popover position="bottom" withArrow shadow="md" width={360}>
      <Popover.Target>
        <UnstyledButton
          aria-label={`${pin.location}: ${LEVEL_LOOKS[pin.level].label}`}
          title={`${pin.location} (${String(pin.left)} left${pin.mark === "priority" ? ", priority hint" : pin.mark === "hint" ? ", hinted" : ""})`}
          pos="absolute"
          left={percent(pin.x - outer / 2, map.width)}
          top={percent(pin.y - outer / 2, map.height)}
          w={percent(outer, map.width)}
          style={{
            aspectRatio: "1",
            background: LEVEL_LOOKS[pin.level].color,
            border: "2px solid rgba(0,0,0,.75)",
            transform:
              pin.shape === "diamond" ? "rotate(45deg) scale(0.71)" : undefined,
          }}
        >
          {pin.mark !== "none" && (
            <Box
              pos="absolute"
              top="-45%"
              right="-45%"
              w="75%"
              h="75%"
              style={{ lineHeight: 0 }}
            >
              <HintMark size="100%" mark={pin.mark} />
            </Box>
          )}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap">
            <LevelDot level={pin.level} size={12} />
            <Text fw={600}>{pin.location}</Text>
          </Group>
          {pin.sections.map((section: SectionView): ReactElement => (
            <SectionRow key={section.id} section={section} />
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function OneMap({ map }: { map: MapView }): ReactElement {
  const { state, imageUrl }: TrackerContextValue = useTrackerContext();
  const [size, setSize] = useState<Size | null>(null);
  const url: string | null = imageUrl(map.image);
  if (url === null) {
    return (
      <Text size="sm" c="dimmed">
        The pack has no picture for the map {map.name}.
      </Text>
    );
  }
  return (
    <Box pos="relative" maw={size?.width} miw={320}>
      <Image
        src={url}
        alt={map.name}
        draggable={false}
        w="100%"
        onLoad={(event: SyntheticEvent<HTMLImageElement>): void => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          setSize({ width: naturalWidth, height: naturalHeight });
        }}
      />
      {size &&
        state.pins
          .filter((pin: PinView): boolean => pin.map === map.name)
          .map((pin: PinView): ReactElement => (
            <Pin key={pin.key} pin={pin} map={size} />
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

/** A layout's map widget: the pack's maps with each location's state. */
export function TrackerMap({ names }: { names: string[] }): ReactElement {
  const { layout }: TrackerContextValue = useTrackerContext();
  const maps: MapView[] =
    names.length === 0
      ? layout.maps
      : layout.maps.filter((map: MapView): boolean => names.includes(map.name));
  const [chosen, setChosen] = useState<string>(maps[0]?.name ?? "");
  const shown: MapView | undefined =
    maps.find((map: MapView): boolean => map.name === chosen) ?? maps[0];
  return (
    <Stack gap="xs">
      {maps.length > 1 && (
        <SegmentedControl
          size="xs"
          data={maps.map((map: MapView): string => map.name)}
          value={shown?.name ?? ""}
          onChange={setChosen}
        />
      )}
      {shown && <OneMap key={shown.name} map={shown} />}
      <Group gap="md">
        <Group gap={4} wrap="nowrap">
          <HintMark size={10} mark="hint" />
          <Text size="xs" c="dimmed">
            Hinted
          </Text>
        </Group>
        <Group gap={4} wrap="nowrap">
          <HintMark size={10} mark="priority" />
          <Text size="xs" c="dimmed">
            Priority hint
          </Text>
        </Group>
        {LEGEND.map((level: Level): ReactElement => (
          <Group key={level} gap={4} wrap="nowrap">
            <LevelDot level={level} />
            <Text size="xs" c="dimmed">
              {LEVEL_LOOKS[level].label}
            </Text>
          </Group>
        ))}
      </Group>
    </Stack>
  );
}
