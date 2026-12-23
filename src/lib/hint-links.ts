import { hasRules } from "@/lib/hint-rules";
import type { HintId, HintNeeds, RoomHint } from "@/lib/hint-store";

export type HintState = "open" | "blocked" | "found";

export type LinkedHint = RoomHint & {
  state: HintState;
  /** Hints needed first, found or not. */
  needs: readonly RoomHint[];
  /** Items the finder still has to receive, hinted or not, as far as we know. */
  missing: readonly string[];
  /** Hints that can't be reached before this one, directly or further on. */
  unlocks: number;
};

export type HintLink = { from: HintId; to: HintId; possible: boolean };

function isFor(hint: RoomHint, slot: number): boolean {
  return hint.receiver.slot === slot || hint.receiver.members.includes(slot);
}

/** Follows links from one hint, in either direction, without looping forever. */
function reachable(
  start: HintId,
  next: (id: HintId) => readonly HintId[],
): Set<HintId> {
  const seen: Set<HintId> = new Set<HintId>();
  const queue: HintId[] = [...next(start)];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...next(id));
  }
  return seen;
}

export function linkHints(
  hints: readonly RoomHint[],
  needs: HintNeeds,
  missingItems: ReadonlyMap<HintId, readonly string[]>,
): LinkedHint[] {
  const byId: Map<HintId, RoomHint> = new Map<HintId, RoomHint>(
    hints.map((hint: RoomHint): [HintId, RoomHint] => [hint.id, hint]),
  );
  const neededBy: Map<HintId, HintId[]> = new Map<HintId, HintId[]>();
  for (const hint of hints) {
    if (hint.found) continue;
    for (const need of needs[hint.id] ?? []) {
      neededBy.set(need, [...(neededBy.get(need) ?? []), hint.id]);
    }
  }

  return hints.map((hint: RoomHint): LinkedHint => {
    const needed: RoomHint[] = (needs[hint.id] ?? [])
      .map((id: HintId): RoomHint | undefined => byId.get(id))
      .filter((need: RoomHint | undefined): need is RoomHint => !!need);
    const missing: readonly string[] = hint.found
      ? []
      : (missingItems.get(hint.id) ?? []);
    const blocked: boolean =
      missing.length > 0 ||
      needed.some((need: RoomHint): boolean => !need.found);
    const unlocks: Set<HintId> = reachable(
      hint.id,
      (id: HintId): readonly HintId[] => neededBy.get(id) ?? [],
    );
    unlocks.delete(hint.id);
    return {
      ...hint,
      state: hint.found ? "found" : blocked ? "blocked" : "open",
      needs: needed,
      missing,
      unlocks: hint.found ? 0 : unlocks.size,
    };
  });
}

/**
 * The unfound hints that wait for this one, directly or further on. With the past,
 * also the found ones that waited for it.
 */
export function getUnlocked(
  hint: LinkedHint,
  hints: readonly LinkedHint[],
  withPast: boolean = false,
): LinkedHint[] {
  const waiting: LinkedHint[] = hints.filter(
    (other: LinkedHint): boolean => withPast || !other.found,
  );
  const ids: Set<HintId> = reachable(hint.id, (id: HintId): HintId[] =>
    waiting
      .filter(({ needs }: LinkedHint): boolean =>
        needs.some((need: RoomHint): boolean => need.id === id),
      )
      .map((other: LinkedHint): HintId => other.id),
  );
  ids.delete(hint.id);
  return waiting.filter(({ id }: LinkedHint): boolean => ids.has(id));
}

/**
 * What this hint waits for, directly or further on, and its own found needs. With
 * the past, also everything that was found to get there.
 */
export function getNeeded(
  hint: LinkedHint,
  hints: readonly LinkedHint[],
  withPast: boolean = false,
): LinkedHint[] {
  const byId: Map<HintId, LinkedHint> = new Map<HintId, LinkedHint>(
    hints.map((other: LinkedHint): [HintId, LinkedHint] => [other.id, other]),
  );
  const ids: Set<HintId> = reachable(hint.id, (id: HintId): HintId[] => {
    const current: LinkedHint | undefined = byId.get(id);
    if (!current || (current.found && !withPast)) return [];
    return current.needs
      .filter(
        (need: RoomHint): boolean => withPast || id === hint.id || !need.found,
      )
      .map((need: RoomHint): HintId => need.id);
  });
  ids.delete(hint.id);
  return hints.filter(({ id }: LinkedHint): boolean => ids.has(id));
}

/**
 * The hints that could block this one. Whoever has to reach the location needs
 * the items, so only items going to them count. Links that would make two
 * hints wait for each other are left out.
 */
export function getCandidates(
  hint: RoomHint,
  hints: readonly RoomHint[],
  needs: HintNeeds,
): RoomHint[] {
  const inWorld: RoomHint[] = hints.filter(
    (other: RoomHint): boolean =>
      other.id !== hint.id && isFor(other, hint.finder.slot),
  );
  if (inWorld.length === 0) return inWorld;

  const waiting: Set<HintId> = reachable(hint.id, (id: HintId): HintId[] =>
    Object.keys(needs).filter(
      (other: HintId): boolean => needs[other]?.includes(id) ?? false,
    ),
  );
  return inWorld.filter((other: RoomHint): boolean => !waiting.has(other.id));
}

/** Why one hint can't be set as needed by another, or null when it can. */
export function getLinkProblem(
  from: RoomHint,
  to: RoomHint,
  hints: readonly RoomHint[],
  needs: HintNeeds,
): string | null {
  if (from.id === to.id) return "A hint can't need itself.";
  if (to.found) return `${to.item} is already found, so it needs nothing.`;
  if (needs[to.id]?.includes(from.id)) return "These are already linked.";
  if (!isFor(from, to.finder.slot)) {
    return `${from.item} goes to ${from.receiver.name}, but ${to.finder.name} has to reach ${to.location}. Only items going to ${to.finder.name} can unlock it.`;
  }
  const isCandidate: boolean = getCandidates(to, hints, needs).some(
    (other: RoomHint): boolean => other.id === from.id,
  );
  return isCandidate ? null : "Then they would both wait for each other.";
}

/**
 * Known links. In games whose rules we don't know, unfound progression items
 * that might also be needed are added as possible links.
 */
export function getLinks(
  hints: readonly LinkedHint[],
  needs: HintNeeds,
): HintLink[] {
  return hints.flatMap((hint: LinkedHint): HintLink[] => {
    const marked: Set<HintId> = new Set<HintId>(
      hint.needs.map((need: RoomHint): HintId => need.id),
    );
    const links: HintLink[] = [...marked].map((id: HintId): HintLink => ({
      from: id,
      to: hint.id,
      possible: false,
    }));
    if (hint.found || hasRules(hint.finder.game)) return links;
    const possible: HintLink[] = getCandidates(hint, hints, needs)
      .filter(
        (other: RoomHint): boolean =>
          !other.found && other.kind === "progression" && !marked.has(other.id),
      )
      .map((other: RoomHint): HintLink => ({
        from: other.id,
        to: hint.id,
        possible: true,
      }));
    return [...links, ...possible];
  });
}
