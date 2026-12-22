import type { HintMarkKind } from "@/lib/poptracker/marks";
import {
  LEVEL,
  type Legend,
  type Level,
  type PinView,
  type SectionView,
} from "@/lib/poptracker/types";

/** What a tracker's rules can give, apart from reachable and done. */
export type Possible = {
  none: boolean;
  inspect: boolean;
  sequenceBreak: boolean;
  hints: boolean;
};

const LEVEL_ORDER: readonly Level[] = [
  LEVEL.Normal,
  LEVEL.Unknown,
  LEVEL.Partial,
  LEVEL.SequenceBreak,
  LEVEL.Inspect,
  LEVEL.None,
  LEVEL.Cleared,
];

/** Leaves out what this tracker can never show. What it shows now always counts. */
export function legendFor(pins: readonly PinView[], possible: Possible): Legend {
  const levels: Set<Level> = new Set<Level>([
    LEVEL.Normal,
    LEVEL.Cleared,
    ...pins.flatMap(({ level, sections }: PinView): Level[] => [
      level,
      ...sections.map((section: SectionView): Level => section.level),
    ]),
  ]);
  if (possible.none) levels.add(LEVEL.None);
  if (possible.inspect) levels.add(LEVEL.Inspect);
  if (possible.sequenceBreak) levels.add(LEVEL.SequenceBreak);
  // A box is only split between several checks that can differ.
  const canDiffer: boolean = possible.none || possible.inspect;
  const hasGroup: boolean = pins.some(
    ({ sections }: PinView): boolean =>
      sections.filter(({ leadsTo }: SectionView): boolean => leadsTo === null).length > 1,
  );
  if (canDiffer && hasGroup) levels.add(LEVEL.Partial);

  const marks: HintMarkKind[] = [];
  if (possible.hints || pins.some(({ mark }: PinView): boolean => mark !== "none")) {
    marks.push("hint", ...(canDiffer ? (["hint-blocked"] as const) : []));
    marks.push("priority", ...(canDiffer ? (["priority-blocked"] as const) : []));
  }
  return {
    levels: LEVEL_ORDER.filter((level: Level): boolean => levels.has(level)),
    marks,
  };
}

/** For a map without rules, where checks are only done or not. */
export const PLAIN_LEGEND: Legend = {
  levels: [LEVEL.Unknown, LEVEL.Cleared],
  marks: ["hint", "priority"],
};
