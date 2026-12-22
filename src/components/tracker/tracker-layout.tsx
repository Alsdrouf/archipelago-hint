"use client";

import { Box, Flex, Paper, Stack, Tabs, Text } from "@mantine/core";
import type { CSSProperties, ReactElement } from "react";

import { TrackerMap } from "@/components/tracker/tracker-map";
import {
  TrackerCode,
  useTrackerContext,
  type TrackerContextValue,
} from "@/components/tracker/tracker-parts";
import { asArray, asNumber, asString, isObject } from "@/lib/poptracker/json";
import type { JsonObject, JsonValue } from "@/lib/poptracker/types";

/** Layout references can loop; deeper than this is surely one. */
const MAX_DEPTH: number = 40;

/**
 * The layouts that PopTracker can show as the whole tracker. The first one a
 * pack has is shown at first: horizontal gives the map the full width.
 */
export const ROOT_LAYOUTS: readonly string[] = [
  "tracker_horizontal",
  "tracker_default",
  "tracker_vertical",
  "tracker_broadcast",
];

type Pair = [number, number];

/** Reads "a,b" or "a" as two numbers. */
function readPair(value: JsonValue | undefined, fallback: number): Pair {
  const parts: number[] = asString(value)
    .split(",")
    .map((part: string): number => asNumber(part, Number.NaN))
    .filter((part: number): boolean => !Number.isNaN(part));
  const [first = fallback, second = first] = parts;
  return [first, second];
}

/** PopTracker's item_size: 3 is 32 pixels, 4 is 48, 10 or more is pixels. */
function itemSize(value: JsonValue | undefined): Pair {
  const toPixels = (size: number): number => {
    if (size >= 10) return size;
    if (size === 4) return 48;
    return 32;
  };
  const [width, height] = readPair(value, 3);
  return [toPixels(width), toPixels(height)];
}

function justify(value: JsonValue | undefined): CSSProperties["justifyContent"] {
  if (value === "left") return "flex-start";
  if (value === "right") return "flex-end";
  return value === "center" ? "center" : undefined;
}

function children(node: JsonObject): JsonValue[] {
  return Array.isArray(node.content) ? node.content : [node.content ?? null];
}

/** A layout's "class" fills in what the node itself leaves out. */
function withClass(node: JsonObject, classes: JsonObject): JsonObject {
  const named: JsonValue | undefined =
    typeof node.class === "string" ? classes[node.class] : undefined;
  return isObject(named) ? { ...named, ...node } : node;
}

function ItemGrid({ node }: { node: JsonObject }): ReactElement {
  const [width, height] = itemSize(node.item_size);
  const [gapX, gapY] = readPair(node.item_margin, 2);
  return (
    <Stack gap={Math.max(gapY, 0)} style={{ alignItems: justify(node.h_alignment) ?? "flex-start" }}>
      {asArray(node.rows).map(
        (row: JsonValue, rowIndex: number): ReactElement => (
          <Flex key={rowIndex} gap={Math.max(gapX, 0)} wrap="nowrap">
            {asArray(row).map(
              (code: JsonValue, index: number): ReactElement => (
                <TrackerCode
                  // Rows never change while a pack is loaded.
                  key={`${String(index)} ${asString(code)}`}
                  code={asString(code)}
                  width={width}
                  height={height}
                />
              ),
            )}
          </Flex>
        ),
      )}
    </Stack>
  );
}

/**
 * PopTracker's dock: each child takes a side, and the last fills the rest. No
 * child gets narrower than its content, or its items would spill over the next
 * one. Maps have no such width, so they still shrink to fit.
 */
function Dock({ items, depth }: { items: JsonValue[]; depth: number }): ReactElement | null {
  const [first, ...rest] = items;
  if (first === undefined) return null;
  if (rest.length === 0) return <LayoutNode node={first} depth={depth} />;
  const side: string = isObject(first) ? asString(first.dock, "top") : "top";
  const isRow: boolean = side === "left" || side === "right";
  const isReversed: boolean = side === "right" || side === "bottom";
  return (
    <Flex
      direction={`${isRow ? "row" : "column"}${isReversed ? "-reverse" : ""}` as CSSProperties["flexDirection"]}
      gap="sm"
      align="flex-start"
    >
      <Box style={{ flex: "none", maxWidth: "100%", minWidth: "min-content" }}>
        <LayoutNode node={first} depth={depth} />
      </Box>
      <Box style={{ flex: "1 1 auto", minWidth: "min-content", width: isRow ? undefined : "100%" }}>
        <Dock items={rest} depth={depth} />
      </Box>
    </Flex>
  );
}

/** Draws one node of a pack's layout JSON. */
export function LayoutNode({ node, depth = 0 }: { node: JsonValue; depth?: number }): ReactElement | null {
  const { layout }: TrackerContextValue = useTrackerContext();
  if (!isObject(node) || depth > MAX_DEPTH) return null;
  const item: JsonObject = withClass(node, layout.classes);
  const next: number = depth + 1;
  const maxWidth: number | undefined =
    item.max_width === undefined ? undefined : asNumber(item.max_width, 0);

  switch (asString(item.type)) {
    case "container":
      return <LayoutNode node={children(item)[0] ?? null} depth={next} />;
    case "dock":
      return <Dock items={children(item)} depth={next} />;
    case "array":
      return (
        <Flex
          direction={item.orientation === "vertical" ? "column" : "row"}
          gap="xs"
          wrap="nowrap"
          justify={justify(item.h_alignment)}
          maw={maxWidth}
        >
          {children(item).map(
            (child: JsonValue, index: number): ReactElement => (
              <LayoutNode key={index} node={child} depth={next} />
            ),
          )}
        </Flex>
      );
    case "group":
      return (
        <Paper withBorder p="xs" maw={maxWidth}>
          <Stack gap="xs">
            {asString(item.header) !== "" && (
              <Text size="sm" fw={600}>
                {asString(item.header)}
              </Text>
            )}
            <LayoutNode node={children(item)[0] ?? null} depth={next} />
          </Stack>
        </Paper>
      );
    case "tabbed": {
      const tabs: JsonObject[] = asArray(item.tabs).filter(isObject);
      if (tabs.length === 0) return null;
      return (
        <Tabs defaultValue="0" keepMounted={false}>
          <Tabs.List>
            {tabs.map(
              (tab: JsonObject, index: number): ReactElement => (
                <Tabs.Tab key={index} value={String(index)}>
                  {asString(tab.title, `Tab ${String(index + 1)}`)}
                </Tabs.Tab>
              ),
            )}
          </Tabs.List>
          {tabs.map(
            (tab: JsonObject, index: number): ReactElement => (
              <Tabs.Panel key={index} value={String(index)} pt="xs">
                <LayoutNode node={tab.content ?? null} depth={next} />
              </Tabs.Panel>
            ),
          )}
        </Tabs>
      );
    }
    case "item": {
      const [width, height] = itemSize(item.item_size);
      return <TrackerCode code={asString(item.item)} width={width} height={height} />;
    }
    case "itemgrid":
      return <ItemGrid node={item} />;
    case "map":
      return (
        <TrackerMap
          names={asArray(item.maps).map((name: JsonValue): string => asString(name))}
        />
      );
    case "layout": {
      const target: JsonValue | undefined = layout.layouts[asString(item.key)];
      return target === undefined ? null : <LayoutNode node={target} depth={next} />;
    }
    case "text":
      return <Text size="sm">{asString(item.text)}</Text>;
    case "canvas":
      return (
        <Box
          pos="relative"
          w={asNumber(item.width, 0)}
          h={asNumber(item.height, 0)}
          style={{ flex: "none" }}
        >
          {children(item).map(
            (child: JsonValue, index: number): ReactElement => (
              <Box
                key={index}
                pos="absolute"
                left={isObject(child) ? asNumber(child.canvas_left, 0) : 0}
                top={isObject(child) ? asNumber(child.canvas_top, 0) : 0}
              >
                <LayoutNode node={child} depth={next} />
              </Box>
            ),
          )}
        </Box>
      );
    default:
      // Such as "recentpins", which needs PopTracker's own pinning.
      return null;
  }
}
