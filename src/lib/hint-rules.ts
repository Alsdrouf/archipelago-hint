import type { HintId, HintNeeds, RoomHint } from "@/lib/hint-store";

/** Names the items that a location can't be reached without. */
type LocationRule = (location: string) => string[];

/**
 * Follows the access rules of the Balatro world, which can be read from its
 * names. An option decides whether stakes are unlocked per deck or for all
 * decks, so both forms are named and only the one in use exists as an item.
 * Rules that need a number of any jokers or vouchers can't be tied to a hint.
 */
function balatroRule(location: string): string[] {
  const [, deck, stake]: (string | undefined)[] =
    /^(.+ Deck) Ante \d+ (\w+ Stake)\b/.exec(location) ?? [];
  if (deck && stake) return [`${deck} ${stake}`, deck, stake];

  const [, challenge]: (string | undefined)[] =
    /^(.+) Challenge Ante \d+\b/.exec(location) ?? [];
  if (challenge) return [`${challenge} Challenge Unlock`, "Challenge Deck"];

  const [, shopStake]: (string | undefined)[] =
    /^Shop Item \d+ at (\w+ Stake)$/.exec(location) ?? [];
  if (shopStake) return [shopStake];

  const [, joker]: (string | undefined)[] =
    /^Discover (.+)$/.exec(location) ?? [];
  return joker ? [joker] : [];
}

const RULES: ReadonlyMap<string, LocationRule> = new Map<string, LocationRule>([
  ["Balatro", balatroRule],
]);

/** Whether links in this game are known, so there is no need to guess them. */
export function hasRules(game: string): boolean {
  return RULES.has(game);
}

const DECK_STAKE_ITEM: RegExp = /^.+ Deck \w+ Stake$/;

/**
 * The items a Balatro deck still needs, going by everything the player received,
 * which includes the decks and stakes that were unlocked from the start. The
 * received items also show how stakes are unlocked: per deck, for all decks, or
 * without items.
 */
function getLockedBy(
  location: string,
  received: ReadonlySet<string>,
): string[] {
  const [, deck, stake]: (string | undefined)[] =
    /^(.+ Deck) Ante \d+ (\w+ Stake)\b/.exec(location) ?? [];
  if (!deck || !stake) return [];

  const items: string[] = [...received];
  // Decks aren't items themselves when each of their stakes is one.
  if (items.some((item: string): boolean => DECK_STAKE_ITEM.test(item))) {
    return [`${deck} ${stake}`].filter(
      (item: string): boolean => !received.has(item),
    );
  }
  const usesStakes: boolean = items.some((item: string): boolean =>
    /^\w+ Stake$/.test(item),
  );
  return (usesStakes ? [deck, stake] : [deck]).filter(
    (item: string): boolean => !received.has(item),
  );
}

/**
 * For each hint in the player's own world, the items they still have to receive.
 * Servers don't tell what other players received, so theirs are left out.
 */
export function getMissingItems(
  hints: readonly RoomHint[],
  slot: number,
  received: ReadonlySet<string>,
): ReadonlyMap<HintId, readonly string[]> {
  return new Map<HintId, readonly string[]>(
    hints
      .filter(
        ({ finder }: RoomHint): boolean =>
          finder.slot === slot && finder.game === "Balatro",
      )
      .map((hint: RoomHint): [HintId, readonly string[]] => [
        hint.id,
        getLockedBy(hint.location, received),
      ]),
  );
}

/** The links that follow from the rules of the games we know. */
export function getRuleNeeds(hints: readonly RoomHint[]): HintNeeds {
  const receivedAs = (slot: number, item: string): string =>
    `${String(slot)}:${item}`;
  const byItem: Map<string, HintId[]> = new Map<string, HintId[]>();
  for (const hint of hints) {
    for (const slot of [hint.receiver.slot, ...hint.receiver.members]) {
      const key: string = receivedAs(slot, hint.item);
      byItem.set(key, [...(byItem.get(key) ?? []), hint.id]);
    }
  }

  const needs: Record<HintId, HintId[]> = {};
  for (const hint of hints) {
    const rule: LocationRule | undefined = RULES.get(hint.finder.game);
    const needed: HintId[] = (rule?.(hint.location) ?? [])
      .flatMap(
        (item: string): HintId[] =>
          byItem.get(receivedAs(hint.finder.slot, item)) ?? [],
      )
      .filter((id: HintId): boolean => id !== hint.id);
    if (needed.length > 0) needs[hint.id] = needed;
  }
  return needs;
}

export function mergeNeeds(rules: HintNeeds, marked: HintNeeds): HintNeeds {
  const merged: Record<HintId, readonly HintId[]> = { ...marked };
  for (const [id, needs] of Object.entries(rules)) {
    merged[id] = [...new Set<HintId>([...needs, ...(marked[id] ?? [])])];
  }
  return merged;
}
