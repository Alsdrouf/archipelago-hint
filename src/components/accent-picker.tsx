"use client";

import { Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { ColorRow } from "@/components/color-row";
import { ACCENTS, showAccent, type Accent } from "@/lib/look";
import { useAccent } from "@/lib/saved-look";

/** Changes the color of buttons, switches and links, for this browser. */
export function AccentPicker(): ReactElement {
  const { chosen, choose } = useAccent();
  return (
    <Stack gap={6} role="group" aria-label="Accent color">
      <Text size="md">Accent color</Text>
      <ColorRow
        colors={ACCENTS}
        chosen={chosen}
        onChoose={(accent: Accent): void => {
          choose(accent);
          showAccent(accent);
        }}
      />
    </Stack>
  );
}
