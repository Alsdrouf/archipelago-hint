"use client";

import type { GameForm, GameOption, OptionGroup } from "@api/contract";
import { Alert, Badge, Group, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { OptionDescription } from "@/components/games/option-field";
import { OptionGroups } from "@/components/games/option-groups";
import { PartLoader } from "@/components/part-loader";
import { describeOption, isChanged } from "@/lib/describe-option";
import type { GameSettings } from "@/lib/game-yaml";
import { useApi, type ApiData } from "@/lib/use-api";

function OptionText({
  option,
  raw,
}: {
  option: GameOption;
  /** As it is in the YAML. */
  raw: unknown;
}): ReactElement {
  const hasChanged: boolean = isChanged(option, raw);
  return (
    <Stack gap={4}>
      <Group justify="space-between" align="flex-start" gap="xs">
        <Text size="sm" fw={600}>
          {option.name}
        </Text>
        <Group gap="xs" maw="100%">
          {hasChanged && (
            <Badge size="xs" variant="light">
              Changed
            </Badge>
          )}
          <Text
            size="sm"
            {...(!hasChanged && { c: "dimmed" })}
            style={{ overflowWrap: "anywhere" }}
          >
            {describeOption(option, raw)}
          </Text>
        </Group>
      </Group>
      <OptionDescription text={option.description} />
    </Stack>
  );
}

/** The settings of a game in words, for reading only. */
export function SettingsView({
  settings: { game, values },
}: {
  settings: GameSettings;
}): ReactElement {
  const { data: form, error }: ApiData<GameForm> = useApi<GameForm>(
    `/games/form?name=${encodeURIComponent(game)}`,
  );

  if (error !== null) return <Alert color="red">{error}</Alert>;
  if (form === null) return <PartLoader />;

  const known: Set<string> = new Set<string>(
    form.groups.flatMap(({ options }: OptionGroup): string[] =>
      options.map(({ key }: GameOption): string => key),
    ),
  );
  const unknown: string[] = Object.keys(values).filter(
    (key: string): boolean => !known.has(key),
  );

  return (
    <Stack>
      <OptionGroups
        groups={form.groups}
        values={values}
        opened={form.groups
          .filter(({ isCollapsed }: OptionGroup): boolean => !isCollapsed)
          .map(({ name }: OptionGroup): string => name)}
        renderOption={(option: GameOption): ReactElement => (
          <OptionText
            key={option.key}
            option={option}
            raw={values[option.key]}
          />
        )}
      />
      {unknown.length > 0 && (
        <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          Only in the YAML: {unknown.join(", ")}.
        </Text>
      )}
    </Stack>
  );
}
