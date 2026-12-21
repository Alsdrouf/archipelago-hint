"use client";

import { Alert, Box, Button, Group, Stack } from "@mantine/core";
import {
  Background,
  Controls,
  Panel,
  ReactFlow,
  type Connection,
  type FinalConnectionState,
  type NodeChangeset,
  type OnConnectStartParams,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useState, type MouseEvent, type ReactElement } from "react";

import {
  createHintEdge,
  createHintNode,
  EDGE_TYPES,
  NODE_TYPES,
  type HintEdge,
  type HintNode,
} from "@/components/hint-map-parts";
import {
  LINK_MENU_HEIGHT,
  LINK_MENU_WIDTH,
  LinkMenu,
} from "@/components/link-menu";
import {
  getLinkProblem,
  type HintLink,
  type LinkedHint,
} from "@/lib/hint-links";
import type { HintId, HintNeeds } from "@/lib/hint-store";
import { NODE_HEIGHT, NODE_WIDTH } from "@/lib/map-arrange";
import type { MapLayout, Place } from "@/lib/map-layout";

/** A hint picked for an arrow that was dropped on an empty spot. */
export type AddedCard = { id: HintId; place: Place };

/** An arrow dropped on an empty spot, which still needs its other end. */
type OpenArrow = {
  id: HintId;
  /** Whether the known hint is the one that unlocks the other. */
  isSource: boolean;
  /** Where it was dropped on the map, or null if a button was used. */
  place: Place | null;
  /** Where the menu opens, inside the map's frame. */
  left: number;
  top: number;
};

type HintFlowProps = {
  /** Tells maps on the same page apart. */
  id: string;
  height: number;
  /** The view is fitted again when this changes. */
  viewKey: string;
  /** Only cards above this are fitted in the view at first. */
  openingHeight?: number;
  drawn: readonly LinkedHint[];
  links: readonly HintLink[];
  places: ReadonlyMap<HintId, Place>;
  /** Every hint that an arrow can be drawn to, drawn or not. */
  hints: readonly LinkedHint[];
  needs: HintNeeds;
  /** Links that come from the game's rules, so they can't be removed. */
  ruleNeeds: HintNeeds;
  self: { slot: number };
  /** The hint this map is about. It gets buttons to add arrows. */
  currentId?: HintId;
  /** Without this, cards can't be moved. */
  onMove?: (moved: MapLayout, isDone: boolean) => void;
  /** Shows a button to put the cards back in order. */
  onTidy?: () => void;
  onOpen: (hint: LinkedHint) => void;
  onLink: (from: HintId, to: HintId, added?: AddedCard) => void;
  onUnlink: (from: HintId, to: HintId) => void;
};

/** A map of hints on which arrows can be drawn and removed. */
export function HintFlow({
  id,
  height,
  viewKey,
  openingHeight = Infinity,
  drawn,
  links,
  places,
  hints,
  needs,
  ruleNeeds,
  self,
  currentId,
  onMove,
  onTidy,
  onOpen,
  onLink,
  onUnlink,
}: HintFlowProps): ReactElement {
  /** While an arrow is drawn, the hints it can end at. */
  const [reachableIds, setReachableIds] = useState<ReadonlySet<HintId> | null>(
    null,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [openArrow, setOpenArrow] = useState<OpenArrow | null>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<
    HintNode,
    HintEdge
  > | null>(null);
  const byId: Map<HintId, LinkedHint> = new Map<HintId, LinkedHint>(
    hints.map((hint: LinkedHint): [HintId, LinkedHint] => [hint.id, hint]),
  );

  function handleNodesChange(changes: NodeChangeset<HintNode>): void {
    const moved: Map<HintId, Place> = new Map<HintId, Place>();
    let isDone: boolean = false;
    for (const change of changes.getByType("position")) {
      if (!change.dragging) isDone = true;
      if (change.position) moved.set(change.id, change.position);
    }
    if (moved.size > 0 || isDone) onMove?.(moved, isDone);
  }

  function getProblem(from: HintId, to: HintId): string | null {
    const source: LinkedHint | undefined = byId.get(from);
    const target: LinkedHint | undefined = byId.get(to);
    if (!source || !target) return "This hint is gone.";
    return getLinkProblem(source, target, hints, needs);
  }

  function handleConnectStart(
    _event: globalThis.MouseEvent | TouchEvent,
    { nodeId, handleType }: OnConnectStartParams,
  ): void {
    setProblem(null);
    setOpenArrow(null);
    if (nodeId === null) return;
    setReachableIds(
      new Set<HintId>(
        drawn
          .map(({ id }: LinkedHint): HintId => id)
          .filter(
            (id: HintId): boolean =>
              id === nodeId ||
              (handleType === "source"
                ? getProblem(nodeId, id)
                : getProblem(id, nodeId)) === null,
          ),
      ),
    );
  }

  /** An arrow can be dropped anywhere on a card, not only on its dot. */
  function handleConnectEnd(
    event: globalThis.MouseEvent | TouchEvent,
    { fromNode, fromHandle, toNode, isValid }: FinalConnectionState,
  ): void {
    setReachableIds(null);
    const point: { clientX: number; clientY: number } | undefined =
      "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point || !fromNode) return;
    const { clientX, clientY } = point;
    const isSource: boolean = fromHandle.type === "source";
    const element: Element | null = document.elementFromPoint(clientX, clientY);
    const dropped: HintId | null | undefined = isValid
      ? toNode?.id
      : element?.closest(".react-flow__node")?.getAttribute("data-id");
    if (dropped === fromNode.id) return;
    if (!dropped) {
      const frame: DOMRect | undefined = element
        ?.closest(".react-flow")
        ?.getBoundingClientRect();
      if (!frame || !flow || element?.closest(".react-flow__panel")) return;
      setOpenArrow({
        id: fromNode.id,
        isSource,
        place: flow.screenToFlowPosition({ x: clientX, y: clientY }),
        left: Math.max(
          0,
          Math.min(clientX - frame.left, frame.width - LINK_MENU_WIDTH),
        ),
        top: Math.max(
          0,
          Math.min(clientY - frame.top, frame.height - LINK_MENU_HEIGHT),
        ),
      });
      return;
    }
    const [from, to]: [HintId, HintId] = isSource
      ? [fromNode.id, dropped]
      : [dropped, fromNode.id];
    const found: string | null = getProblem(from, to);
    setProblem(found);
    if (found !== null) return;
    onLink(from, to);
  }

  /** Puts the picked hint where the arrow was dropped. */
  function handlePick(picked: HintId, arrow: OpenArrow): void {
    const { isSource, place }: OpenArrow = arrow;
    setOpenArrow(null);
    const [from, to]: [HintId, HintId] = isSource
      ? [arrow.id, picked]
      : [picked, arrow.id];
    onLink(
      from,
      to,
      place
        ? {
            id: picked,
            place: {
              x: isSource ? place.x : place.x - NODE_WIDTH,
              y: place.y - NODE_HEIGHT / 2,
            },
          }
        : undefined,
    );
  }

  /** Does the same as drawing an arrow, for keyboards and small screens. */
  function openMenu(isSource: boolean): void {
    if (currentId === undefined) return;
    setProblem(null);
    setOpenArrow({
      id: currentId,
      isSource,
      place: null,
      left: 0,
      top: 0,
    });
  }

  const openHint: LinkedHint | undefined =
    openArrow === null ? undefined : byId.get(openArrow.id);
  const pickable: LinkedHint[] = openArrow
    ? hints
        .filter(
          ({ id }: LinkedHint): boolean =>
            (openArrow.isSource
              ? getProblem(openArrow.id, id)
              : getProblem(id, openArrow.id)) === null,
        )
        .sort(
          (a: LinkedHint, b: LinkedHint): number =>
            Number(a.found) - Number(b.found) ||
            b.wantedBy.length - a.wantedBy.length ||
            a.item.localeCompare(b.item),
        )
    : [];

  const nodes: HintNode[] = drawn.map((hint: LinkedHint): HintNode =>
    createHintNode(places.get(hint.id), {
      hint,
      self,
      isCurrent: hint.id === currentId,
      isOutOfReach: reachableIds !== null && !reachableIds.has(hint.id),
      isEditable: true,
    }),
  );
  const edges: HintEdge[] = links.map((link: HintLink): HintEdge => {
    const isDrawnByPlayer: boolean =
      !link.possible && !ruleNeeds[link.to]?.includes(link.from);
    return createHintEdge(link, {
      isFound: byId.get(link.from)?.found ?? false,
      onRemove: isDrawnByPlayer
        ? (): void => onUnlink(link.from, link.to)
        : undefined,
    });
  });

  return (
    <Stack gap="xs">
      {currentId !== undefined && (
        <Group gap="xs">
          <Button
            size="compact-sm"
            variant="default"
            onClick={(): void => openMenu(false)}
          >
            Add what it needs
          </Button>
          <Button
            size="compact-sm"
            variant="default"
            onClick={(): void => openMenu(true)}
          >
            Add what it unlocks
          </Button>
        </Group>
      )}
      <Box
        h={height}
        pos="relative"
        bd="1px solid var(--mantine-color-default-border)"
        style={{ borderRadius: "var(--mantine-radius-md)" }}
      >
        {openArrow && openHint && (
          <LinkMenu
            key={`${openArrow.id} ${String(openArrow.left)} ${String(openArrow.top)}`}
            title={
              openArrow.isSource
                ? `What does ${openHint.item} unlock?`
                : `What does ${openHint.item} need first?`
            }
            emptyText={
              openArrow.isSource
                ? `No other hint in ${openHint.receiver.name}'s world can wait for this one.`
                : `No other hint is for an item going to ${openHint.finder.name}, who has to reach ${openHint.location}.`
            }
            hints={pickable}
            self={self}
            left={openArrow.left}
            top={openArrow.top}
            onPick={(picked: HintId): void => handlePick(picked, openArrow)}
            onClose={(): void => setOpenArrow(null)}
          />
        )}
        {problem !== null && (
          <Alert
            color="yellow"
            variant="filled"
            autoContrast
            pos="absolute"
            top={8}
            left={8}
            right={8}
            style={{ zIndex: 10 }}
            title="This arrow isn't possible"
            withCloseButton
            onClose={(): void => setProblem(null)}
          >
            {problem}
          </Alert>
        )}
        <ReactFlow<HintNode, HintEdge>
          id={id}
          key={viewKey}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          fitView
          fitViewOptions={{
            maxZoom: 1,
            nodes: nodes.filter(
              (node: HintNode): boolean => node.position.y < openingHeight,
            ),
          }}
          minZoom={0.1}
          // A click that slips a little is still a click.
          nodeDragThreshold={5}
          nodesDraggable={onMove !== undefined}
          onInit={setFlow}
          onNodesChange={handleNodesChange}
          isValidConnection={({
            source,
            target,
          }: Connection | HintEdge): boolean =>
            getProblem(source, target) === null
          }
          onConnectStart={handleConnectStart}
          onConnectEnd={handleConnectEnd}
          edgesFocusable={false}
          deleteKeyCode={null}
          preventScrolling={false}
          zoomOnScroll={false}
          onNodeClick={(_event: MouseEvent, node: HintNode): void => {
            if (!node.data.hint.found && node.id !== currentId)
              onOpen(node.data.hint);
          }}
        >
          <Background />
          <Controls showInteractive={false} />
          {onTidy && (
            <Panel position="top-right">
              <Button
                size="compact-sm"
                variant="default"
                title="Put every card back in order"
                onClick={onTidy}
              >
                Tidy up
              </Button>
            </Panel>
          )}
        </ReactFlow>
      </Box>
    </Stack>
  );
}
