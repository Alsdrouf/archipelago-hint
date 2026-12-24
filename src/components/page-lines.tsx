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
import type { LinePicture } from "@/lib/moving-lines";

/**
 * The lines behind the page, which avoid the mouse. Until they can move, and for those
 * who want less motion, the page has them as a picture.
 */
export function PageLines(): ReactElement | null {
  const wantsLessMotion: boolean = useReducedMotion();
  const canvas: RefObject<HTMLCanvasElement | null> =
    useRef<HTMLCanvasElement>(null);
  const [isReady, setIsReady] = useState<boolean>(false);

  useEffect((): (() => void) | undefined => {
    const controller: AbortController = new AbortController();
    let stop: (() => void) | undefined;
    async function start(): Promise<void> {
      const { readPicture, startMovingLines } =
        await import("@/lib/moving-lines");
      const response: Response = await fetch((picture as StaticImageData).src, {
        signal: controller.signal,
      });
      const lines: LinePicture = readPicture(await response.text());
      if (controller.signal.aborted || !canvas.current) return;
      stop = startMovingLines(canvas.current, lines);
      setIsReady(true);
    }
    // Only a decoration, so the picture stays when it doesn't work.
    if (!wantsLessMotion) start().catch((): void => undefined);
    return (): void => {
      controller.abort();
      stop?.();
    };
  }, [wantsLessMotion]);

  if (wantsLessMotion) return null;
  return (
    <canvas
      ref={canvas}
      className="page-lines"
      data-ready={isReady || undefined}
      aria-hidden
    />
  );
}
