import {
  Graph,
  layout,
  type GraphLabel,
  type NodeLabel,
  type Point,
} from "@dagrejs/dagre";

import type { HintLink, LinkedHint } from "@/lib/hint-links";
import type { HintId } from "@/lib/hint-store";
import type { MapLayout, Place } from "@/lib/map-layout";

export const NODE_WIDTH: number = 250;
export const NODE_HEIGHT: number = 92;
const NODE_GAP: number = 24;
/** Hints without links are laid out in rows of this many. */
const GRID_COLUMNS: number = 4;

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

/** Keeps cards where they were left, and puts the others below those. */
export function placeCards(
  hints: readonly LinkedHint[],
  links: readonly HintLink[],
  layout: MapLayout,
): Map<HintId, Place> {
  const places: Map<HintId, Place> = new Map<HintId, Place>();
  for (const { id } of hints) {
    const place: Place | undefined = layout.get(id);
    if (place) places.set(id, place);
  }
  const others: LinkedHint[] = hints.filter(
    ({ id }: LinkedHint): boolean => !places.has(id),
  );
  if (others.length === 0) return places;

  const otherIds: Set<HintId> = new Set<HintId>(
    others.map(({ id }: LinkedHint): HintId => id),
  );
  const kept: Place[] = [...places.values()];
  const left: number = Math.min(...kept.map(({ x }: Place): number => x));
  const bottom: number = Math.max(...kept.map(({ y }: Place): number => y));
  const arranged: Map<HintId, Point> = arrange(
    others,
    links.filter(
      ({ from, to }: HintLink): boolean =>
        otherIds.has(from) && otherIds.has(to),
    ),
  );
  for (const [id, { x, y }] of arranged) {
    places.set(
      id,
      kept.length > 0
        ? {
            x: x - NODE_WIDTH / 2 + left,
            y: y + bottom + NODE_HEIGHT + 2 * NODE_GAP,
          }
        : { x, y },
    );
  }
  return places;
}
