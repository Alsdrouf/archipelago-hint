"use client";

import { Box, Portal, Text } from "@mantine/core";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type DragEvent,
  type ReactElement,
  type ReactNode,
} from "react";

const hasFiles = (event: DragEvent): boolean =>
  event.dataTransfer.types.includes("Files");

/** Next to the area, the browser would open the file and leave the page. */
function ignoreFile(event: globalThis.DragEvent): void {
  if (event.defaultPrevented || !event.dataTransfer?.types.includes("Files")) {
    return;
  }
  event.preventDefault();
  event.dataTransfer.dropEffect = "none";
}

function ignoreFiles(): () => void {
  window.addEventListener("dragover", ignoreFile);
  window.addEventListener("drop", ignoreFile);
  return (): void => {
    window.removeEventListener("dragover", ignoreFile);
    window.removeEventListener("drop", ignoreFile);
  };
}

function Overlay({
  text,
  isWholePage = false,
}: {
  text: string;
  isWholePage?: boolean;
}): ReactElement {
  return (
    <Box
      pos={isWholePage ? "fixed" : "absolute"}
      inset={0}
      display="flex"
      bg="color-mix(in srgb, var(--mantine-color-body) 85%, transparent)"
      style={{
        alignItems: "center",
        justifyContent: "center",
        border: "2px dashed var(--mantine-primary-color-filled)",
        borderRadius: "var(--mantine-radius-md)",
        pointerEvents: "none",
        zIndex: isWholePage ? 150 : 10,
        minHeight: 120,
      }}
    >
      <Text fw={600}>{text}</Text>
    </Box>
  );
}

/** Takes files dropped anywhere on the page. */
export function PageDrop({
  text,
  isDisabled = false,
  onFiles,
}: {
  text: string;
  isDisabled?: boolean;
  onFiles: (files: File[]) => void;
}): ReactElement | null {
  const [isOver, setIsOver] = useState<boolean>(false);
  const handleFiles = useEffectEvent(onFiles);

  useEffect((): (() => void) | undefined => {
    if (isDisabled) return ignoreFiles();
    let depth = 0;
    const has = (event: globalThis.DragEvent): boolean =>
      event.dataTransfer?.types.includes("Files") ?? false;
    function enter(event: globalThis.DragEvent): void {
      if (!has(event)) return;
      event.preventDefault();
      depth += 1;
      setIsOver(true);
    }
    function over(event: globalThis.DragEvent): void {
      if (!has(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
    function leave(event: globalThis.DragEvent): void {
      if (!has(event)) return;
      depth = Math.max(depth - 1, 0);
      if (depth === 0) setIsOver(false);
    }
    function drop(event: globalThis.DragEvent): void {
      if (!has(event)) return;
      event.preventDefault();
      depth = 0;
      setIsOver(false);
      const files: File[] = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) handleFiles(files);
    }
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return (): void => {
      setIsOver(false);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [isDisabled]);

  // Boxes of glass keep what is in them, so it can't cover the page from there.
  return isOver ? (
    <Portal>
      <Overlay text={text} isWholePage />
    </Portal>
  ) : null;
}

/** Takes files dropped anywhere on its children. */
export function FileDrop({
  text,
  isDisabled = false,
  onFiles,
  children,
}: {
  /** What happens, shown while files are over it. */
  text: string;
  isDisabled?: boolean;
  onFiles: (files: File[]) => void;
  children: ReactNode;
}): ReactElement {
  const [isOver, setIsOver] = useState<boolean>(false);
  // Entering a child leaves the parent, so entries and exits are counted.
  const depth = useRef<number>(0);

  useEffect(ignoreFiles, []);

  return (
    <Box
      pos="relative"
      onDragEnter={(event: DragEvent): void => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setIsOver(true);
      }}
      onDragOver={(event: DragEvent): void => {
        if (!hasFiles(event)) return;
        // Without this, the browser opens the file instead of dropping it here.
        event.preventDefault();
        event.dataTransfer.dropEffect = isDisabled ? "none" : "copy";
      }}
      onDragLeave={(event: DragEvent): void => {
        if (!hasFiles(event)) return;
        depth.current = Math.max(depth.current - 1, 0);
        if (depth.current === 0) setIsOver(false);
      }}
      onDrop={(event: DragEvent): void => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setIsOver(false);
        const files: File[] = [...event.dataTransfer.files];
        if (files.length > 0 && !isDisabled) onFiles(files);
      }}
    >
      {children}
      {isOver && !isDisabled && <Overlay text={text} />}
    </Box>
  );
}
