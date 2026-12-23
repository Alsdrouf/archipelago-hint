import type { HistoryRow, PlayerActivity, RoomActivity } from "@api/contract";

export type PlayerResult = {
  slot: number;
  activity: PlayerActivity;
  /** 1 for who finished first. Null before the goal. */
  place: number | null;
  /** Items that they found for others, and others for them, by playing. */
  sent: number;
  received: number;
  /** The longest time between two of their checks. 0 with fewer than two. */
  longestBreak: number;
};

/** How much of a player's checks was done at a time, from 0 to 1. */
export type ProgressPoint = { time: number; share: number };
export type ProgressLine = { slot: number; points: readonly ProgressPoint[] };

const hasTime = ([time]: HistoryRow): boolean => time > 0;
const share = ({ checked, total }: PlayerActivity): number =>
  total > 0 ? checked / total : 1;

/** Who finished first comes first, then who is the furthest. */
export function getResults(
  { players }: RoomActivity,
  history: readonly HistoryRow[],
): PlayerResult[] {
  const played: HistoryRow[] = history.filter(
    ([, , , , , , isAutomatic]: HistoryRow): boolean => isAutomatic === 0,
  );
  const results: PlayerResult[] = Object.entries(players).map(
    ([key, activity]: [string, PlayerActivity]): PlayerResult => {
      const slot: number = Number(key);
      const own: HistoryRow[] = played.filter(
        ([, finder]: HistoryRow): boolean => finder === slot,
      );
      const times: number[] = own
        .filter(hasTime)
        .map(([time]: HistoryRow): number => time);
      return {
        slot,
        activity,
        place: null,
        sent: own.filter(
          ([, , receiver]: HistoryRow): boolean => receiver !== slot,
        ).length,
        received: played.filter(
          ([, finder, receiver]: HistoryRow): boolean =>
            receiver === slot && finder !== slot,
        ).length,
        longestBreak: times.reduce(
          (longest: number, time: number, index: number): number =>
            Math.max(longest, time - (times[index - 1] ?? time)),
          0,
        ),
      };
    },
  );
  results.sort((a: PlayerResult, b: PlayerResult): number => {
    const first: number | null = a.activity.finishedAt;
    const second: number | null = b.activity.finishedAt;
    if (first !== null && second !== null) return first - second;
    if (first !== null || second !== null) return first === null ? 1 : -1;
    return share(b.activity) - share(a.activity);
  });
  return results.map((result: PlayerResult, index: number): PlayerResult => ({
    ...result,
    place: result.activity.finishedAt === null ? null : index + 1,
  }));
}

/** More points than this can't be told apart on a screen. */
const POINTS_MAX: number = 300;

function thin(points: readonly ProgressPoint[]): readonly ProgressPoint[] {
  const step: number = Math.ceil(points.length / POINTS_MAX);
  return points.filter(
    (_: ProgressPoint, index: number): boolean =>
      index % step === 0 || index === points.length - 1,
  );
}

/** Everyone's checks over time. Empty when no time is known. */
export function getProgressLines(
  { players }: RoomActivity,
  history: readonly HistoryRow[],
): ProgressLine[] {
  const timed: HistoryRow[] = history.filter(hasTime);
  const start: number | undefined = timed[0]?.[0];
  const end: number | undefined = timed.at(-1)?.[0];
  if (start === undefined || end === undefined || end === start) return [];
  return Object.entries(players).map(
    ([key, { total }]: [string, PlayerActivity]): ProgressLine => {
      const slot: number = Number(key);
      const own: HistoryRow[] = history.filter(
        ([, finder]: HistoryRow): boolean => finder === slot,
      );
      let done: number = own.filter(
        (row: HistoryRow): boolean => !hasTime(row),
      ).length;
      const toShare = (count: number): number =>
        total > 0 ? count / total : 1;
      const points: ProgressPoint[] = [{ time: start, share: toShare(done) }];
      for (const [time] of own.filter(hasTime)) {
        done += 1;
        points.push({ time, share: toShare(done) });
      }
      points.push({ time: end, share: toShare(done) });
      return { slot, points: thin(points) };
    },
  );
}

/** How far a player was at a time. */
export function shareAt({ points }: ProgressLine, time: number): number {
  return (
    points.findLast((point: ProgressPoint): boolean => point.time <= time)
      ?.share ?? 0
  );
}
