"use client";

import { useReducedMotion } from "@mantine/hooks";
import type { StaticImageData } from "next/image";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";

import picture from "@/app/page-lines.svg";
import type { Background } from "@/lib/look";
import { useBackground } from "@/lib/saved-look";

/** Returns how to stop. */
type Start = (canvas: HTMLCanvasElement) => () => void;

/** The code of each only loads for those who chose it. */
const LOADERS: Readonly<
  Record<Background, (signal: AbortSignal) => Promise<Start>>
> = {
  lines: async (signal: AbortSignal): Promise<Start> => {
    const { readPicture, startMovingLines } =
      await import("@/lib/moving-lines");
    const response: Response = await fetch((picture as StaticImageData).src, {
      signal,
    });
    const lines = readPicture(await response.text());
    return (canvas: HTMLCanvasElement): (() => void) =>
      startMovingLines(canvas, lines);
  },
  rain: async (): Promise<Start> => (await import("@/lib/rain")).startRain,
  points: async (): Promise<Start> =>
    (await import("@/lib/linked-points")).startLinkedPoints,
};

/** What moves behind the page. Lines that stay in place are only styles. */
export function PageBackground(): ReactElement | null {
  const wantsLessMotion: boolean = useReducedMotion();
  const { background, isInteractive } = useBackground();
  if (wantsLessMotion || (background === "lines" && !isInteractive)) {
    return null;
  }
  return (
    <MovingCanvas
      key={background}
      background={background}
      isInteractive={isInteractive}
    />
  );
}

function MovingCanvas({
  background,
  isInteractive,
}: {
  background: Background;
  isInteractive: boolean;
}): ReactElement {
  const canvas: RefObject<HTMLCanvasElement | null> =
    useRef<HTMLCanvasElement>(null);
  const [isReady, setIsReady] = useState<boolean>(false);

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    let stop: (() => void) | undefined;
    async function load(): Promise<void> {
      const start: Start = await LOADERS[background](controller.signal);
      if (controller.signal.aborted || !canvas.current) return;
      stop = start(canvas.current);
      setIsReady(true);
    }
    // Only a decoration, so the page does without it when it doesn't work.
    load().catch((): void => undefined);
    return (): void => {
      controller.abort();
      stop?.();
    };
  }, [background]);

  return (
    <canvas
      ref={canvas}
      className="page-canvas"
      data-shows={background}
      data-ready={isReady || undefined}
      data-interactive={isInteractive || undefined}
      aria-hidden
    />
  );
}
