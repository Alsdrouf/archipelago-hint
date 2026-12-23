"use client";

import type { GameForm as Form, GameOption, OptionGroup } from "@api/contract";
import { Alert, Group, Loader, Select, Stack, TextInput } from "@mantine/core";
import {
  useCallback,
  useEffect,
  useRef,
  type ChangeEvent,
  type ReactElement,
} from "react";

import { OptionField } from "@/components/games/option-field";
import { OptionGroups } from "@/components/games/option-groups";
import {
  PLAYER_NAME_MAX,
  withOptions,
  withPlayerName,
  type GameSettings,
  type OptionValue,
} from "@/lib/game-yaml";
import { useApi, type ApiData } from "@/lib/use-api";

type GameFormProps = {
  yaml: string;
  /** What the YAML says. */
  settings: GameSettings;
  onChange: (yaml: string) => void;
};

/** The settings of a game as a form. The YAML stays the only place that has them. */
export function GameForm({
  yaml,
  settings: { game, name, values },
  onChange,
}: GameFormProps): ReactElement {
  const { data: form, error }: ApiData<Form> = useApi<Form>(
    `/games/form?name=${encodeURIComponent(game)}`,
  );

  // The same function every time, so that only the changed option renders again.
  const latest = useRef({ yaml, onChange });
  useEffect((): void => {
    latest.current = { yaml, onChange };
  });
  const change = useCallback(
    (key: string, value: OptionValue | undefined): void => {
      const current = latest.current;
      current.onChange(withOptions(current.yaml, game, { [key]: value }));
    },
    [game],
  );

  if (error !== null) return <Alert color="red">{error}</Alert>;
  if (form === null) return <Loader size="sm" aria-label="Loading the form" />;

  return (
    <Stack>
      <Group grow align="flex-start">
        <TextInput
          label="Player name"
          description="To connect with"
          maxLength={PLAYER_NAME_MAX}
          value={name}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            onChange(withPlayerName(yaml, event.currentTarget.value))
          }
        />
        {form.presets.length > 0 && (
          <Select
            label="Preset"
            description="Changes several options at once"
            placeholder="Choose one"
            value={null}
            data={form.presets.map((preset): string => preset.name)}
            onChange={(chosen: string | null): void => {
              const preset = form.presets.find(
                (one): boolean => one.name === chosen,
              );
              if (preset) onChange(withOptions(yaml, game, preset.values));
            }}
          />
        )}
      </Group>
      <OptionGroups
        groups={form.groups}
        opened={form.groups
          .filter(({ isCollapsed }, index) => index === 0 && !isCollapsed)
          .map((group: OptionGroup): string => group.name)}
        describeGroup={(options: GameOption[]): string => {
          const set: number = options.filter(
            ({ key }: GameOption): boolean => values[key] !== undefined,
          ).length;
          return set > 0 ? `, ${String(set)} set` : "";
        }}
        renderOption={(option: GameOption): ReactElement => (
          <OptionField
            key={option.key}
            option={option}
            raw={values[option.key]}
            names={form}
            onChange={change}
          />
        )}
      />
    </Stack>
  );
}
