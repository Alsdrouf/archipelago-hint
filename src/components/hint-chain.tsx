"use client";

import type { Client } from "archipelago.js";
import { useState, type ReactElement } from "react";

import { HintFlow, type AddedCard } from "@/components/hint-flow";
import {
  getLinks,
  getNeeded,
  getUnlocked,
  type HintLink,
  type LinkedHint,
} from "@/lib/hint-links";
import type { HintId, HintNeeds } from "@/lib/hint-store";
import { placeCards } from "@/lib/map-arrange";
import type { MapLayout, Place } from "@/lib/map-layout";

const HEIGHT: number = 360;

/** Set once a card is moved: from then on, cards stay where they are. */
type MovedCards = {
  layout: MapLayout;
  /** Which links the view was fitted to, so that moving doesn't refit it. */
  fittedLinks: string;
  /** Cards dropped in view, for which there is no need to refit it either. */
  droppedIds: ReadonlySet<HintId>;
};

type HintChainProps = {
  client: Client;
  hint: LinkedHint;
  hints: readonly LinkedHint[];
  needs: HintNeeds;
  ruleNeeds: HintNeeds;
  self: { slot: number };
  /** Also shows what was found and unlocked before. */
  withPast: boolean;
  onOpen: (hint: LinkedHint) => void;
  onLink: (from: HintId, to: HintId) => void;
  onUnlink: (from: HintId, to: HintId) => void;
};

/** A small map to see and change what a hint needs and what it unlocks. */
export function HintChain({
  hint,
  hints,
  needs,
  withPast,
  onLink,
  ...rest
}: HintChainProps): ReactElement {
  /** Hints linked here to another card than the hint's own. */
  const [addedIds, setAddedIds] = useState<ReadonlySet<HintId>>(
    new Set<HintId>(),
  );
  const [moved, setMoved] = useState<MovedCards | null>(null);
  const [tidyCount, setTidyCount] = useState<number>(0);
  const chainIds: Set<HintId> = new Set<HintId>(
    [
      hint,
      ...getNeeded(hint, hints, withPast),
      ...getUnlocked(hint, hints, withPast),
    ].map(({ id }: LinkedHint): HintId => id),
  );
  const candidates: LinkedHint[] = hints.filter(
    ({ id }: LinkedHint): boolean => chainIds.has(id) || addedIds.has(id),
  );
  const candidateIds: Set<HintId> = new Set<HintId>(
    candidates.map(({ id }: LinkedHint): HintId => id),
  );
  const links: HintLink[] = getLinks(candidates, needs).filter(
    ({ from, to, possible }: HintLink): boolean =>
      !possible && candidateIds.has(from) && candidateIds.has(to),
  );
  const drawn: LinkedHint[] = candidates.filter(
    ({ id }: LinkedHint): boolean =>
      chainIds.has(id) ||
      links.some(({ from, to }: HintLink): boolean => from === id || to === id),
  );
  const places: Map<HintId, Place> = placeCards(
    drawn,
    links,
    moved?.layout ?? new Map<HintId, Place>(),
  );
  const fittedLinks: string =
    moved?.fittedLinks ??
    links
      .map(({ from, to }: HintLink): string => `${from}>${to}`)
      .sort()
      .join();
  const fittedIds: HintId[] = drawn
    .map(({ id }: LinkedHint): HintId => id)
    .filter((id: HintId): boolean => !moved?.droppedIds.has(id))
    .sort();

  function keepPlaces(changed: MapLayout, dropped?: HintId): void {
    setMoved({
      layout: new Map<HintId, Place>([
        ...(moved?.layout ?? []),
        ...places,
        ...changed,
      ]),
      fittedLinks,
      droppedIds: new Set<HintId>([
        ...(moved?.droppedIds ?? []),
        ...(dropped === undefined ? [] : [dropped]),
      ]),
    });
  }

  return (
    <HintFlow
      id="hint-chain"
      height={HEIGHT}
      viewKey={JSON.stringify([fittedLinks, fittedIds, tidyCount])}
      drawn={drawn}
      links={links}
      places={places}
      hints={hints}
      needs={needs}
      currentId={hint.id}
      onMove={(changed: MapLayout): void => keepPlaces(changed)}
      onTidy={
        moved
          ? (): void => {
              setMoved(null);
              setTidyCount(tidyCount + 1);
            }
          : undefined
      }
      onLink={(from: HintId, to: HintId, added?: AddedCard): void => {
        // Until a card is moved, the map puts new cards in order by itself.
        if (moved && added) {
          keepPlaces(
            new Map<HintId, Place>([[added.id, added.place]]),
            added.id,
          );
        }
        setAddedIds(new Set<HintId>([...addedIds, from, to]));
        onLink(from, to);
      }}
      {...rest}
    />
  );
}
