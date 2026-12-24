import type { ScrollAreaProps } from "@mantine/core";
import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from "react";

/** Games can have thousands of names, which would be slow to show at once. */
const FIRST = 50;
/** How close to the end the next ones are added, in pixels. */
const DISTANCE = 200;

type Shown = { search: string; limit: number; resets: number };

export type MoreOptions = {
  /** How many options to show for now. */
  limit: number;
  /** For the scroll area that the options are in. */
  scrollAreaProps: Pick<ScrollAreaProps, "viewportProps" | "viewportRef">;
  /**
   * Starts with the first ones again. For when the list opens, as browsers remember
   * how far it was scrolled, and when it closes, so that few are left on the page.
   */
  reset: () => void;
};

/** Shows more options of a list while it is scrolled. Starts over with each search. */
export function useMoreOptions(search: string): MoreOptions {
  const viewport: RefObject<HTMLDivElement | null> =
    useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Shown>({
    search,
    limit: FIRST,
    resets: 0,
  });
  const { limit, resets }: Shown = shown;
  if (shown.search !== search) setShown({ search, limit: FIRST, resets });

  // Otherwise it would be at the end of the shorter list, and get longer again.
  useLayoutEffect((): void => {
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [search, resets]);

  return {
    limit,
    scrollAreaProps: {
      viewportRef: viewport,
      viewportProps: {
        onScroll: ({ currentTarget }: UIEvent<HTMLDivElement>): void => {
          const { scrollTop, scrollHeight, clientHeight } = currentTarget;
          if (scrollHeight - clientHeight - scrollTop > DISTANCE) return;
          const options: number =
            currentTarget.querySelectorAll('[role="option"]').length;
          // Fewer when all are there, or when the last ones are still added.
          if (options < limit) return;
          setShown((current: Shown): Shown =>
            current.limit === limit
              ? // More each time, as every step draws all of them again.
                {
                  ...current,
                  limit: limit + Math.max(FIRST, Math.round(limit / 2)),
                }
              : current,
          );
        },
      },
    },
    reset: (): void =>
      setShown((current: Shown): Shown => ({
        ...current,
        limit: FIRST,
        resets: current.resets + 1,
      })),
  };
}
