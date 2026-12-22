"use client";

import { Box, Text } from "@mantine/core";
import {
  useRef,
  useState,
  type DragEvent,
  type ReactElement,
  type ReactNode,
} from "react";

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer.types.includes("Files");
}

/** Takes zips dropped anywhere on its children. */
export function PackDrop({
  onFiles,
  children,
}: {
  onFiles: (files: File[]) => void;
  children: ReactNode;
}): ReactElement {
  const [isOver, setIsOver] = useState<boolean>(false);
  // Entering a child leaves the parent, so entries and exits are counted.
  const depth = useRef<number>(0);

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
        event.dataTransfer.dropEffect = "copy";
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
        if (files.length > 0) onFiles(files);
      }}
    >
      {children}
      {isOver && (
        <Box
          pos="absolute"
          inset={0}
          display="flex"
          bg="color-mix(in srgb, var(--mantine-color-body) 85%, transparent)"
          style={{
            alignItems: "center",
            justifyContent: "center",
            border: "2px dashed var(--mantine-color-blue-filled)",
            borderRadius: "var(--mantine-radius-md)",
            pointerEvents: "none",
            zIndex: 10,
            minHeight: 120,
          }}
        >
          <Text fw={600}>Drop the pack or .apworld to open it</Text>
        </Box>
      )}
    </Box>
  );
}
