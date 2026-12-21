"use client";

import "@xyflow/react/dist/style.css";

import {
  Graph,
  layout,
  type GraphLabel,
  type NodeLabel,
  type Point,
} from "@dagrejs/dagre";
import {
  Box,
  Group,
  Paper,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  useMemo,
  useState,
  type ChangeEvent,
  type MouseEvent,
  type ReactElement,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { getLinks, type HintLink, type LinkedHint } from "@/lib/hint-links";
import type {
  HintId,
  HintNeeds,
  HintPlayer,
  RoomHint,
} from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";

const NODE_WIDTH: number = 250;
const NODE_HEIGHT: number = 92;
const NODE_GAP: number = 24;
/** Hints without links are laid out in rows of this many. */
const GRID_COLUMNS: number = 4;
/** A longer map opens on its top part, so that the cards stay readable. */
const OPENING_HEIGHT: number = 600;
/** Past this, possible links only make a tangle. */
const MAX_POSSIBLE_LINKS: number = 120;

type HintNodeData = { hint: LinkedHint; self: { slot: number } };
type HintNode = Node<HintNodeData, "hint">;

function HintCard({ data }: NodeProps<HintNode>): ReactElement {
  const { hint, self }: HintNodeData = data;
  return (
    <Paper
      withBorder
      px="sm"
      py={6}
      w={NODE_WIDTH}
      h={NODE_HEIGHT}
      opacity={hint.found ? 0.6 : 1}
      style={{
        borderColor:
          hint.state === "blocked" ? "var(--mantine-color-red-text)" : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" truncate title={hint.item}>
          <ColoredPart kind={hint.kind} text={hint.item} />
        </Text>
        <HintStateBadge state={hint.state} />
      </Group>
      <Text size="xs" truncate>
        for <ColoredPart {...playerPart(hint.receiver, self, hint.receiver.name)} />
        {hint.wantedBy.length > 0 && (
          <Text span inherit c="yellow">
            {" "}
            ★ {hint.wantedBy.map((player: HintPlayer): string => player.name).join(", ")}
          </Text>
        )}
      </Text>
      <Text size="xs" truncate title={hint.location}>
        <ColoredPart kind="location" text={hint.location} />
      </Text>
      <Text size="xs" truncate>
        in{" "}
        <ColoredPart {...playerPart(hint.finder, self, hint.finder.name)} />
        &apos;s world
      </Text>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </Paper>
  );
}

const NODE_TYPES: { hint: typeof HintCard } = { hint: HintCard };

/** Collects the unfound hints reached by following `next` from the given ones. */
function follow(
  start: readonly LinkedHint[],
  next: (hint: LinkedHint) => readonly LinkedHint[],
): LinkedHint[] {
  const result: Map<HintId, LinkedHint> = new Map<HintId, LinkedHint>();
  const queue: LinkedHint[] = [...start];
  for (let hint = queue.pop(); hint; hint = queue.pop()) {
    if (result.has(hint.id)) continue;
    result.set(hint.id, hint);
    if (hint.found) continue;
    queue.push(
      ...next(hint).filter((other: LinkedHint): boolean => !other.found),
    );
  }
  return [...result.values()];
}

/**
 * Completes the chains that the shown hints are part of: everything they
 * unlock, then everything that any of those wait for.
 */
function withChains(
  shown: readonly LinkedHint[],
  byId: ReadonlyMap<HintId, LinkedHint>,
): LinkedHint[] {
  const neededBy: Map<HintId, LinkedHint[]> = new Map<HintId, LinkedHint[]>();
  for (const hint of byId.values()) {
    for (const need of hint.needs) {
      neededBy.set(need.id, [...(neededBy.get(need.id) ?? []), hint]);
    }
  }
  const unlocked: LinkedHint[] = follow(
    shown,
    (hint: LinkedHint): readonly LinkedHint[] => neededBy.get(hint.id) ?? [],
  );
  return follow(unlocked, (hint: LinkedHint): LinkedHint[] =>
    hint.needs.flatMap((need: RoomHint): LinkedHint[] => {
      const blocker: LinkedHint | undefined = byId.get(need.id);
      return blocker ? [blocker] : [];
    }),
  );
}

/**
 * How wanted each hint is, counting the hints it leads to: what blocks a
 * priority matters as much as the priority itself.
 */
function getUrgency(
  hints: readonly LinkedHint[],
  links: readonly HintLink[],
): Map<HintId, number> {
  const urgency: Map<HintId, number> = new Map<HintId, number>();
  const raise = (id: HintId, value: number): void => {
    if ((urgency.get(id) ?? 0) >= value) return;
    urgency.set(id, value);
    for (const link of links) {
      if (link.to === id && !link.possible) raise(link.from, value);
    }
  };
  for (const hint of hints) raise(hint.id, hint.wantedBy.length);
  return urgency;
}

/** Splits the hints into groups that no link connects. */
function getGroups(
  hints: readonly LinkedHint[],
  links: readonly HintLink[],
): HintId[][] {
  const neighbours: Map<HintId, HintId[]> = new Map<HintId, HintId[]>(
    hints.map((hint: LinkedHint): [HintId, HintId[]] => [hint.id, []]),
  );
  for (const { from, to } of links) {
    neighbours.get(from)?.push(to);
    neighbours.get(to)?.push(from);
  }
  const seen: Set<HintId> = new Set<HintId>();
  const groups: HintId[][] = [];
  for (const { id } of hints) {
    const group: HintId[] = [];
    const queue: HintId[] = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      group.push(next);
      queue.push(...(neighbours.get(next) ?? []));
    }
    if (group.length > 0) groups.push(group);
  }
  return groups;
}

/** Places linked hints from left to right, with priorities at the top. */
function arrange(
  hints: readonly LinkedHint[],
  links: readonly HintLink[],
): Map<HintId, Point> {
  const urgency: Map<HintId, number> = getUrgency(hints, links);
  const urgencyOf = (id: HintId): number => urgency.get(id) ?? 0;
  const mostUrgent = (ids: readonly HintId[]): number =>
    Math.max(...ids.map(urgencyOf));
  const groups: HintId[][] = getGroups(hints, links).sort(
    (a: HintId[], b: HintId[]): number =>
      mostUrgent(b) - mostUrgent(a) ||
      Number(b.length > 1) - Number(a.length > 1),
  );

  const positions: Map<HintId, Point> = new Map<HintId, Point>();
  let top: number = 0;
  let gridColumn: number = 0;
  for (const group of groups) {
    const [first] = group;
    if (first !== undefined && group.length === 1) {
      if (gridColumn === GRID_COLUMNS) {
        gridColumn = 0;
        top += NODE_HEIGHT + NODE_GAP;
      }
      positions.set(first, {
        x: NODE_WIDTH / 2 + gridColumn * (NODE_WIDTH + NODE_GAP),
        y: top,
      });
      gridColumn += 1;
      continue;
    }
    if (gridColumn > 0) {
      gridColumn = 0;
      top += NODE_HEIGHT + NODE_GAP;
    }
    const ids: Set<HintId> = new Set<HintId>(group);
    const graph: Graph<GraphLabel, NodeLabel, object> = new Graph<
      GraphLabel,
      NodeLabel,
      object
    >();
    graph.setGraph({ rankdir: "LR", nodesep: NODE_GAP, ranksep: 90 });
    graph.setDefaultEdgeLabel((): object => ({}));
    for (const id of group) {
      graph.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    }
    for (const link of links) {
      if (ids.has(link.from)) graph.setEdge(link.from, link.to);
    }
    layout(graph);

    const columns: Map<number, HintId[]> = new Map<number, HintId[]>();
    const yOf = (id: HintId): number => graph.node(id).y ?? 0;
    for (const id of group) {
      const x: number = graph.node(id).x ?? 0;
      columns.set(x, [...(columns.get(x) ?? []), id]);
    }
    const highest: number = Math.min(...group.map(yOf));
    for (const [x, column] of columns) {
      // Cards are equally tall, so they can trade places within a column.
      const slots: number[] = column
        .map(yOf)
        .sort((a: number, b: number): number => a - b);
      column
        .sort(
          (a: HintId, b: HintId): number =>
            urgencyOf(b) - urgencyOf(a) || yOf(a) - yOf(b),
        )
        .forEach((id: HintId, index: number): void => {
          positions.set(id, { x, y: top + (slots[index] ?? 0) - highest });
        });
    }
    top += Math.max(...group.map(yOf)) - highest + NODE_HEIGHT + NODE_GAP;
  }
  return positions;
}

type HintMapProps = {
  /** Hints that match the filters. */
  shown: readonly LinkedHint[];
  hints: readonly LinkedHint[];
  needs: HintNeeds;
  self: { slot: number };
  onEdit: (hint: LinkedHint) => void;
};

export function HintMap({
  shown,
  hints,
  needs,
  self,
  onEdit,
}: HintMapProps): ReactElement {
  const [wantsPossible, setWantsPossible] = useState<boolean>(false);
  const [wantsAll, setWantsAll] = useState<boolean>(false);
  const selfSlot: number = self.slot;

  const { nodes, edges, possibleCount, hiddenCount } = useMemo((): {
    nodes: HintNode[];
    edges: Edge[];
    possibleCount: number;
    hiddenCount: number;
  } => {
    const byId: Map<HintId, LinkedHint> = new Map<HintId, LinkedHint>(
      hints.map((hint: LinkedHint): [HintId, LinkedHint] => [hint.id, hint]),
    );
    const visible: LinkedHint[] = withChains(shown, byId);
    const visibleIds: Set<HintId> = new Set<HintId>(
      visible.map((hint: RoomHint): HintId => hint.id),
    );
    const allLinks: HintLink[] = getLinks(visible, needs).filter(
      (link: HintLink): boolean =>
        visibleIds.has(link.from) && visibleIds.has(link.to),
    );
    const possible: number = allLinks.filter(
      (link: HintLink): boolean => link.possible,
    ).length;
    const drawPossible: boolean =
      wantsPossible && possible <= MAX_POSSIBLE_LINKS;
    const links: HintLink[] = allLinks.filter(
      (link: HintLink): boolean => !link.possible || drawPossible,
    );
    const linkedIds: Set<HintId> = new Set<HintId>(
      links.flatMap((link: HintLink): HintId[] => [link.from, link.to]),
    );
    // Priorities are worth showing even when nothing is linked to them.
    const drawn: LinkedHint[] = visible.filter(
      (hint: LinkedHint): boolean =>
        wantsAll ||
        linkedIds.has(hint.id) || hint.wantedBy.length > 0,
    );
    const positions: Map<HintId, Point> = arrange(drawn, links);

    return {
      nodes: drawn.map(
        (hint: LinkedHint): HintNode => ({
          id: hint.id,
          type: "hint",
          position: positions.get(hint.id) ?? { x: 0, y: 0 },
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
          data: { hint, self: { slot: selfSlot } },
          ariaLabel: `${hint.item} for ${hint.receiver.name}, ${hint.state}`,
        }),
      ),
      edges: links.map((link: HintLink): Edge => {
        const color: string = link.possible
          ? "var(--mantine-color-dimmed)"
          : byId.get(link.from)?.found
            ? "var(--mantine-color-green-text)"
            : "var(--mantine-color-red-text)";
        return {
          id: `${link.from}>${link.to}`,
          source: link.from,
          target: link.to,
          style: {
            stroke: color,
            strokeWidth: link.possible ? 1 : 2,
            strokeDasharray: link.possible ? "4 4" : undefined,
            opacity: link.possible ? 0.6 : 1,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color },
        };
      }),
      possibleCount: possible,
      hiddenCount: visible.length - drawn.length,
    };
  }, [shown, hints, needs, selfSlot, wantsPossible, wantsAll]);

  const tooMany: boolean = wantsPossible && possibleCount > MAX_POSSIBLE_LINKS;

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          Arrows go from what has to be found first to what it unlocks. Select a
          hint to set its priority or what it needs.
          Drag to move around.
        </Text>
        <Group gap="lg">
          <Switch
            size="sm"
            label="Hints without links"
            checked={wantsAll}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setWantsAll(event.currentTarget.checked)
            }
          />
          <Switch
            size="sm"
            label="Possible links"
            checked={wantsPossible}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setWantsPossible(event.currentTarget.checked)
            }
          />
        </Group>
      </Group>
      {tooMany && (
        <Text size="sm">
          There are {possibleCount} possible links, too many to draw. Filter the
          hints to see them.
        </Text>
      )}
      {nodes.length > 0 ? (
        <Box
          h={560}
          bd="1px solid var(--mantine-color-default-border)"
          style={{ borderRadius: "var(--mantine-radius-md)" }}
        >
          <ReactFlow<HintNode>
            // Start over with a fitted view when other hints are shown.
            key={nodes.map((node: HintNode): string => node.id).join()}
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{
              maxZoom: 1,
              nodes: nodes.filter(
                (node: HintNode): boolean => node.position.y < OPENING_HEIGHT,
              ),
            }}
            minZoom={0.1}
            nodesDraggable={false}
            nodesConnectable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            preventScrolling={false}
            zoomOnScroll={false}
            onNodeClick={(_event: MouseEvent, node: HintNode): void => {
              if (!node.data.hint.found) onEdit(node.data.hint);
            }}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        </Box>
      ) : (
        !tooMany && (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            None of these hints need each other, as far as we know.
            {possibleCount > 0 &&
              !wantsPossible &&
              " Turn on possible links to see guesses."}
          </Text>
        )
      )}
      <Text size="xs" c="dimmed">
        Solid red: still blocking. Solid green: found. {" "}
        {wantsPossible &&
          "Dashed: a guess, for games whose rules we don't know. "}
        {hiddenCount > 0 &&
          ` ${String(hiddenCount)} ${hiddenCount === 1 ? "hint" : "hints"} without links not drawn.`}
      </Text>
    </Stack>
  );
}
