"use client";

import {
  Switch,
  useComputedColorScheme,
  useMantineColorScheme,
} from "@mantine/core";
import { useMounted, useReducedMotion } from "@mantine/hooks";
import { useId, type ChangeEvent, type ReactElement } from "react";
import { flushSync } from "react-dom";

import classes from "./color-scheme-switch.module.css";

/** One drawing for both, so that the sun can turn into the moon. */
function SunMoonIcon(): ReactElement {
  const maskId: string = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      className={classes.icon}
      aria-hidden
    >
      <mask id={maskId}>
        <rect width={24} height={24} fill="white" />
        <circle className={classes.shadow} cx={17} cy={7} r={8} fill="black" />
      </mask>
      <g mask={`url(#${maskId})`}>
        <circle
          className={classes.disc}
          cx={12}
          cy={12}
          r={10}
          fill="currentColor"
        />
      </g>
      <path
        className={classes.rays}
        d="M12 2v1.5M12 20.5v1.5M2 12h1.5M20.5 12h1.5M4.9 4.9l1.1 1.1M18 18l1.1 1.1M4.9 19.1l1.1-1.1M18 6l1.1-1.1"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Follows the system until it is used, and is then remembered. The server doesn't know
 * the mode, so the styles take it from the page, where a script sets it before anything
 * is drawn. That way the switch is there from the start, and right.
 */
export function ColorSchemeSwitch(): ReactElement {
  // Mantine otherwise turns every animation off while the mode changes.
  const { setColorScheme } = useMantineColorScheme({ keepTransitions: true });
  const mounted: boolean = useMounted();
  const colorScheme: "light" | "dark" = useComputedColorScheme("light");
  // A saved mode is known before React compares the page with the server's, which has
  // to match. Nobody sees the difference, as the styles don't depend on this.
  const isDark: boolean = mounted && colorScheme === "dark";
  const reduceMotion: boolean = useReducedMotion();

  function change(next: "light" | "dark"): void {
    if (reduceMotion || !("startViewTransition" in document)) {
      setColorScheme(next);
      return;
    }
    // The browser fades from how the page looked to how it looks afterwards.
    const fade: ViewTransition = document.startViewTransition((): void => {
      flushSync((): void => setColorScheme(next));
    });
    // Flipping the switch again during a fade skips the rest of it.
    fade.ready.catch((): void => undefined);
  }

  return (
    <Switch
      size="md"
      aria-label="Dark mode"
      checked={isDark}
      onChange={(event: ChangeEvent<HTMLInputElement>): void =>
        change(event.currentTarget.checked ? "dark" : "light")
      }
      thumbIcon={<SunMoonIcon />}
      withThumbIndicator={false}
      style={{ viewTransitionName: "color-scheme-switch" }}
      classNames={{ track: classes.track, thumb: classes.thumb }}
    />
  );
}
