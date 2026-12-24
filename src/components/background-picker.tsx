"use client";

import { SimpleGrid, Stack, Switch, Text, UnstyledButton } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import type { ChangeEvent, ReactElement } from "react";

import classes from "@/components/background-picker.module.css";
import { BackgroundPreview } from "@/components/background-preview";
import { ColorRow } from "@/components/color-row";
import {
  BACKGROUNDS,
  BACKGROUND_COLORS,
  showBackground,
  showBackgroundColor,
  usualBackgroundColor,
  type Background,
  type BackgroundColor,
} from "@/lib/look";
import { useAccent, useBackground, useBackgroundColor } from "@/lib/saved-look";

/** What the mouse does there, on one line, so that the menu keeps its size. */
const TEXTS: Readonly<
  Record<Background, { label: string; description: string }>
> = {
  lines: {
    label: "Lines",
    description: "They avoid the mouse.",
  },
  rain: { label: "Rain", description: "Click a drop to pop it." },
  points: {
    label: "Linked points",
    description: "They link to the mouse.",
  },
};

/** What is behind the boxes of the page. */
export function BackgroundPicker(): ReactElement {
  const { background, isInteractive } = useBackground();
  const color = useBackgroundColor();
  const { chosen: accent } = useAccent();
  const wantsLessMotion: boolean = useReducedMotion();
  const chosen: Background = wantsLessMotion ? "lines" : background;

  function choose(value: Background): void {
    useBackground.setState({ background: value });
    showBackground(value);
  }

  return (
    <Stack gap="xs" role="group" aria-label="Background">
      <Text size="md">Background</Text>
      <SimpleGrid cols={3} spacing={6}>
        {BACKGROUNDS.map((value: Background): ReactElement => (
          <UnstyledButton
            key={value}
            className={classes["tile"] ?? ""}
            aria-pressed={value === chosen}
            disabled={wantsLessMotion}
            onClick={(): void => choose(value)}
          >
            <BackgroundPreview
              background={value}
              isInteractive={isInteractive && !wantsLessMotion}
            />
            <span className={classes["label"]}>{TEXTS[value].label}</span>
          </UnstyledButton>
        ))}
      </SimpleGrid>
      <div role="group" aria-label="Background color">
        <ColorRow
          colors={BACKGROUND_COLORS}
          chosen={color.chosen ?? usualBackgroundColor(chosen, accent)}
          onChoose={(value: BackgroundColor): void => {
            color.choose(value);
            showBackgroundColor(value);
          }}
        />
      </div>
      <Switch
        size="md"
        label="Interactive"
        description={
          wantsLessMotion
            ? "Off, as your device is set to show less motion."
            : TEXTS[chosen].description
        }
        checked={isInteractive && !wantsLessMotion}
        disabled={wantsLessMotion}
        onChange={(event: ChangeEvent<HTMLInputElement>): void => {
          useBackground.setState({
            isInteractive: event.currentTarget.checked,
          });
        }}
      />
    </Stack>
  );
}
