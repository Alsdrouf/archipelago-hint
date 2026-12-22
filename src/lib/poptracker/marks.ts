import {
  LEVEL,
  type Level,
  type PinMark,
  type SectionHint,
  type SectionView,
} from "@/lib/poptracker/types";

export type HintMarkKind = Exclude<PinMark, "none">;

/** The star that a location shows when it has several, first to last. */
const ORDER: readonly HintMarkKind[] = [
  "priority",
  "priority-blocked",
  "hint",
  "hint-blocked",
];

/** The star for one hint. Without rules, nothing counts as out of reach. */
export function hintMark(isPriority: boolean, level: Level): HintMarkKind {
  const isBlocked: boolean = level < LEVEL.SequenceBreak && level !== LEVEL.Unknown;
  if (isPriority) return isBlocked ? "priority-blocked" : "priority";
  return isBlocked ? "hint-blocked" : "hint";
}

/**
 * One star for a location, from its checks that are left. A pack's
 * Highlight.Priority gives a plain star: most packs set it on every hint for a
 * progression item, not on the ones that players marked.
 */
export function pinMark(sections: readonly SectionView[]): PinMark {
  const marks: Set<HintMarkKind> = new Set<HintMarkKind>(
    sections
      .filter(({ left }: SectionView): boolean => left > 0)
      .flatMap(({ hints, highlight, level }: SectionView): HintMarkKind[] => [
        ...hints.map(({ priority }: SectionHint): HintMarkKind => hintMark(priority, level)),
        ...(highlight > 0 ? [hintMark(false, level)] : []),
      ]),
  );
  return ORDER.find((mark: HintMarkKind): boolean => marks.has(mark)) ?? "none";
}
