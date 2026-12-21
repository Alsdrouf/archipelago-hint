import { hasRules } from "@/lib/hint-rules";
import type { HintId, HintNeeds, RoomHint } from "@/lib/hint-store";

export type HintState = "open" | "blocked" | "found";

export type LinkedHint = RoomHint & {
  state: HintState;
  /** Hints needed first, found or not. */
  needs: readonly RoomHint[];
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
    const blocked: boolean = needed.some(
      (need: RoomHint): boolean => !need.found,
    );
    const unlocks: Set<HintId> = reachable(
      hint.id,
      (id: HintId): readonly HintId[] => neededBy.get(id) ?? [],
    );
    unlocks.delete(hint.id);
    return {
      ...hint,
      state: hint.found ? "found" : blocked ? "blocked" : "open",
      needs: needed,
      unlocks: hint.found ? 0 : unlocks.size,
    };
  });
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
    const links: HintLink[] = [...marked].map(
      (id: HintId): HintLink => ({ from: id, to: hint.id, possible: false }),
    );
    if (hint.found || hasRules(hint.finder.game)) return links;
    const possible: HintLink[] = getCandidates(hint, hints, needs)
      .filter(
        (other: RoomHint): boolean =>
          !other.found && other.kind === "progression" && !marked.has(other.id),
      )
      .map(
        (other: RoomHint): HintLink => ({
          from: other.id,
          to: hint.id,
          possible: true,
        }),
      );
    return [...links, ...possible];
  });
}
