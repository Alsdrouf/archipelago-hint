"use client";

import { Group, Stack, Switch, Text } from "@mantine/core";
import type { Client } from "archipelago.js";
import { useMemo, useState, type ChangeEvent, type ReactElement } from "react";

import { HintFlow, type AddedCard } from "@/components/hint-flow";
import { useAddressSwitch } from "@/lib/address";
import { getLinks, type HintLink, type LinkedHint } from "@/lib/hint-links";
import type { HintId, HintNeeds, RoomHint } from "@/lib/hint-store";
import { placeCards } from "@/lib/map-arrange";
import {
  loadMapLayout,
  saveMapLayout,
  type MapLayout,
  type Place,
} from "@/lib/map-layout";

/** A longer map opens on its top part, so that the cards stay readable. */
const OPENING_HEIGHT: number = 600;
/** Past this, possible links only make a tangle. */
const MAX_POSSIBLE_LINKS: number = 120;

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

type HintMapProps = {
  client: Client;
  /** Hints that match the filters. */
  shown: readonly LinkedHint[];
  hints: readonly LinkedHint[];
  needs: HintNeeds;
  /** Links that come from the game's rules, so they can't be removed. */
  ruleNeeds: HintNeeds;
  self: { slot: number };
  /** Identifies the room, to remember where its cards are. */
  room: string;
  /** The view is fitted again when this changes. */
  search: string;
  onEdit: (hint: LinkedHint) => void;
  onLink: (from: HintId, to: HintId) => void;
  onUnlink: (from: HintId, to: HintId) => void;
};

export function HintMap({
  client,
  shown,
  hints,
  needs,
  ruleNeeds,
  self,
  room,
  search,
  onEdit,
  onLink,
  onUnlink,
}: HintMapProps): ReactElement {
  const [wantsPossible, setWantsPossible] = useAddressSwitch("possibleLinks");
  const [wantsAll, setWantsAll] = useAddressSwitch("unlinkedHints");
  const [layout, setLayout] = useState<MapLayout>((): MapLayout =>
    loadMapLayout(room),
  );
  /** Hints linked here count as shown, even if the search leaves them out. */
  const [addedIds, setAddedIds] = useState<ReadonlySet<HintId>>(
    new Set<HintId>(),
  );
  const [tidyCount, setTidyCount] = useState<number>(0);

  const byId: Map<HintId, LinkedHint> = useMemo(
    (): Map<HintId, LinkedHint> =>
      new Map<HintId, LinkedHint>(
        hints.map((hint: LinkedHint): [HintId, LinkedHint] => [hint.id, hint]),
      ),
    [hints],
  );
  const { drawn, links, possibleCount, hiddenCount } = useMemo((): {
    drawn: LinkedHint[];
    links: HintLink[];
    possibleCount: number;
    hiddenCount: number;
  } => {
    const added: LinkedHint[] = [...addedIds]
      .map((id: HintId): LinkedHint | undefined => byId.get(id))
      .filter((hint: LinkedHint | undefined): hint is LinkedHint => !!hint);
    const visible: LinkedHint[] = withChains([...shown, ...added], byId);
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
    const drawnLinks: HintLink[] = allLinks.filter(
      (link: HintLink): boolean => !link.possible || drawPossible,
    );
    const linkedIds: Set<HintId> = new Set<HintId>(
      drawnLinks.flatMap((link: HintLink): HintId[] => [link.from, link.to]),
    );
    // Priorities are worth showing even when nothing is linked to them.
    const drawnHints: LinkedHint[] = visible.filter(
      (hint: LinkedHint): boolean =>
        wantsAll || linkedIds.has(hint.id) || hint.wantedBy.length > 0,
    );
    return {
      drawn: drawnHints,
      links: drawnLinks,
      possibleCount: possible,
      hiddenCount: visible.length - drawnHints.length,
    };
  }, [shown, byId, needs, wantsPossible, wantsAll, addedIds]);

  const places: Map<HintId, Place> = useMemo(
    (): Map<HintId, Place> => placeCards(drawn, links, layout),
    [drawn, links, layout],
  );

  /** From the first move on, no card moves unless the player moves it. */
  function keepPlaces(moved: MapLayout, isDone: boolean): void {
    const next: MapLayout = new Map<HintId, Place>([
      ...layout,
      ...places,
      ...moved,
    ]);
    setLayout(next);
    if (isDone) saveMapLayout(room, next);
  }

  /** Until a card is moved, a new arrow puts all of them in order again. */
  function keepMovedPlaces(): void {
    if (layout.size > 0) keepPlaces(new Map<HintId, Place>(), true);
  }

  function handleLink(from: HintId, to: HintId, added?: AddedCard): void {
    if (added) {
      setAddedIds(new Set<HintId>([...addedIds, from, to]));
      keepPlaces(new Map<HintId, Place>([[added.id, added.place]]), true);
    } else keepMovedPlaces();
    onLink(from, to);
  }

  function handleUnlink(from: HintId, to: HintId): void {
    keepMovedPlaces();
    onUnlink(from, to);
  }

  const tooMany: boolean = wantsPossible && possibleCount > MAX_POSSIBLE_LINKS;

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          Arrows go from what has to be found first to what it unlocks. Drag
          from a card&apos;s right dot to what it unlocks, or from its left dot
          to what it needs. Drop it on an empty spot to pick from every hint.
          Drag cards to move them, and click one for details.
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
      {drawn.length > 0 ? (
        <HintFlow
          client={client}
          id="hint-map"
          height={560}
          // Start over with a fitted view for another search, but not when
          // hints change by themselves while the map is in use.
          viewKey={JSON.stringify([search, wantsAll, wantsPossible, tidyCount])}
          openingHeight={OPENING_HEIGHT}
          drawn={drawn}
          links={links}
          places={places}
          hints={hints}
          needs={needs}
          ruleNeeds={ruleNeeds}
          self={self}
          onMove={keepPlaces}
          onTidy={
            layout.size > 0
              ? (): void => {
                  setLayout(new Map<HintId, Place>());
                  saveMapLayout(room, new Map<HintId, Place>());
                  setTidyCount(tidyCount + 1);
                }
              : undefined
          }
          onOpen={onEdit}
          onLink={handleLink}
          onUnlink={handleUnlink}
        />
      ) : (
        !tooMany && (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            None of these hints need each other, as far as we know.
            {!wantsAll &&
              " Turn on hints without links to draw arrows yourself."}
            {possibleCount > 0 &&
              !wantsPossible &&
              " Turn on possible links to see guesses."}
          </Text>
        )
      )}
      <Text size="xs" c="dimmed">
        Solid red: still blocking. Solid green: found.{" "}
        {wantsPossible &&
          "Dashed: a guess, for games whose rules we don't know. "}
        {hiddenCount > 0 &&
          ` ${String(hiddenCount)} ${hiddenCount === 1 ? "hint" : "hints"} without links not drawn.`}
      </Text>
    </Stack>
  );
}
