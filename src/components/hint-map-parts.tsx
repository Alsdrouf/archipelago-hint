"use client";

import "@xyflow/react/dist/style.css";

import { CloseButton, Group, Paper, Text } from "@mantine/core";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { CSSProperties, ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import type { HintLink, LinkedHint } from "@/lib/hint-links";
import type { HintPlayer } from "@/lib/hint-store";
import { NODE_HEIGHT, NODE_WIDTH } from "@/lib/map-arrange";
import type { Place } from "@/lib/map-layout";
import { playerPart } from "@/lib/server-feed";

type HintNodeData = {
  hint: LinkedHint;
  self: { slot: number };
  /** While an arrow is drawn, whether it can't end at this hint. */
  isOutOfReach?: boolean;
  /** Whether the small map is about this hint. */
  isCurrent?: boolean;
  /** Whether arrows can be drawn from and to this card. */
  isEditable?: boolean;
};
export type HintNode = Node<HintNodeData, "hint">;
export type HintEdge = Edge<{ onRemove?: () => void }, "hint">;

/** Large enough to grab. */
const HANDLE_STYLE: CSSProperties = {
  width: 14,
  height: 14,
  background: "var(--mantine-color-blue-filled)",
};

/** The arrows still need a place to start and end. */
const HIDDEN_STYLE: CSSProperties = { visibility: "hidden" };

function HintCard({ data }: NodeProps<HintNode>): ReactElement {
  const { hint, self, isOutOfReach, isCurrent, isEditable }: HintNodeData =
    data;
  return (
    <Paper
      withBorder
      px="sm"
      py={6}
      w={NODE_WIDTH}
      h={NODE_HEIGHT}
      opacity={isOutOfReach ? 0.25 : hint.found ? 0.6 : 1}
      style={{
        borderColor:
          hint.state === "blocked"
            ? "var(--mantine-color-red-text)"
            : undefined,
        outline: isCurrent
          ? "2px solid var(--mantine-color-blue-filled)"
          : undefined,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={isEditable && !hint.found}
        style={isEditable && !hint.found ? HANDLE_STYLE : HIDDEN_STYLE}
        title="Drag to what this needs first"
      />
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" truncate title={hint.item}>
          <ColoredPart kind={hint.kind} text={hint.item} />
        </Text>
        <HintStateBadge state={hint.state} />
      </Group>
      <Text size="xs" truncate>
        for{" "}
        <ColoredPart {...playerPart(hint.receiver, self, hint.receiver.name)} />
        {hint.wantedBy.length > 0 && (
          <Text span inherit c="yellow">
            {" "}
            ★{" "}
            {hint.wantedBy
              .map((player: HintPlayer): string => player.name)
              .join(", ")}
          </Text>
        )}
      </Text>
      <Text size="xs" truncate title={hint.location}>
        <ColoredPart kind="location" text={hint.location} />
      </Text>
      <Text size="xs" truncate>
        in <ColoredPart {...playerPart(hint.finder, self, hint.finder.name)} />
        &apos;s world
      </Text>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={isEditable}
        style={isEditable ? HANDLE_STYLE : HIDDEN_STYLE}
        title="Drag to what this unlocks"
      />
    </Paper>
  );
}

/** An arrow, with a cross to remove it if a player drew it. */
function HintArrow({
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  style,
  markerEnd,
  data,
}: EdgeProps<HintEdge>): ReactElement {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  return (
    <>
      <BaseEdge path={path} style={style} markerEnd={markerEnd} />
      {data?.onRemove && (
        <EdgeLabelRenderer>
          <CloseButton
            className="nodrag nopan"
            aria-label="Remove this arrow"
            title="Remove this arrow"
            c="white"
            bg="gray.6"
            radius="xl"
            size={18}
            iconSize={12}
            pos="absolute"
            style={{
              pointerEvents: "all",
              transform: `translate(-50%, -50%) translate(${String(labelX)}px, ${String(labelY)}px)`,
            }}
            onClick={data.onRemove}
          />
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const NODE_TYPES: { hint: typeof HintCard } = { hint: HintCard };
export const EDGE_TYPES: { hint: typeof HintArrow } = { hint: HintArrow };

export function createHintNode(
  position: Place | undefined,
  data: HintNodeData,
): HintNode {
  const { hint }: HintNodeData = data;
  return {
    id: hint.id,
    type: "hint",
    position: position ?? { x: 0, y: 0 },
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    // Without this, the arrows are drawn anew each time a card moves.
    measured: { width: NODE_WIDTH, height: NODE_HEIGHT },
    data,
    ariaLabel: `${hint.item} for ${hint.receiver.name}, ${hint.state}`,
  };
}

export function createHintEdge(
  { from, to, possible }: HintLink,
  { isFound, onRemove }: { isFound: boolean; onRemove?: () => void },
): HintEdge {
  const color: string = possible
    ? "var(--mantine-color-dimmed)"
    : isFound
      ? "var(--mantine-color-green-text)"
      : "var(--mantine-color-red-text)";
  return {
    id: `${from}>${to}`,
    type: "hint",
    data: { onRemove },
    source: from,
    target: to,
    style: {
      stroke: color,
      strokeWidth: possible ? 1 : 2,
      strokeDasharray: possible ? "4 4" : undefined,
      opacity: possible ? 0.6 : 1,
    },
    markerEnd: { type: MarkerType.ArrowClosed, color },
  };
}
