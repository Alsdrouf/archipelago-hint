"use client";

import { CheckIcon, ColorSwatch, Group, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { ACCENTS, showAccent, type Accent } from "@/lib/look";
import { useAccent } from "@/lib/saved-accent";

/** Changes the color of buttons, switches and links, for this browser. */
export function AccentPicker(): ReactElement {
  const { accent: chosen, setAccent } = useAccent();

  function choose(accent: Accent): void {
    setAccent(accent);
    showAccent(accent);
  }

  return (
    <Stack gap={6} role="group" aria-label="Accent color">
      <Text size="md">Accent color</Text>
      <Group gap={5} wrap="nowrap" justify="space-between">
        {ACCENTS.map((accent: Accent): ReactElement => (
          <ColorSwatch
            key={accent}
            component="button"
            type="button"
            size={21}
            color={`var(--mantine-color-${accent}-7)`}
            c="white"
            style={{ cursor: "pointer" }}
            aria-label={accent}
            aria-pressed={accent === chosen}
            title={accent}
            onClick={(): void => choose(accent)}
          >
            {accent === chosen && <CheckIcon size={10} />}
          </ColorSwatch>
        ))}
      </Group>
    </Stack>
  );
}
