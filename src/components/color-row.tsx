import { CheckIcon, ColorSwatch, Group } from "@mantine/core";
import type { ReactElement } from "react";

type ColorRowProps<T extends string> = {
  /** Names of Mantine's colors. */
  colors: readonly T[];
  chosen: T;
  onChoose: (color: T) => void;
};

/** Colors to choose from, all on one line of the settings. */
export function ColorRow<T extends string>({
  colors,
  chosen,
  onChoose,
}: ColorRowProps<T>): ReactElement {
  return (
    <Group gap={3} wrap="nowrap" justify="space-between">
      {colors.map((color: T): ReactElement => (
        <ColorSwatch
          key={color}
          component="button"
          type="button"
          size={21}
          color={`var(--mantine-color-${color}-7)`}
          c="white"
          style={{ cursor: "pointer" }}
          aria-label={color}
          aria-pressed={color === chosen}
          title={color}
          onClick={(): void => onChoose(color)}
        >
          {color === chosen && <CheckIcon size={10} />}
        </ColorSwatch>
      ))}
    </Group>
  );
}
