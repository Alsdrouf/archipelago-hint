"use client";

import type { GameForm, GameOption, OptionGroup } from "@api/contract";
import { Alert, Badge, Group, Stack, Switch, Text } from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { OptionDescription } from "@/components/games/option-field";
import { OptionGroups } from "@/components/games/option-groups";
import { PartLoader } from "@/components/part-loader";
import { describeOption } from "@/lib/describe-option";
import type { GameSettings } from "@/lib/game-yaml";
import { useApi, type ApiData } from "@/lib/use-api";

function OptionText({
  option,
  text,
  isChanged,
}: {
  option: GameOption;
  text: string;
  isChanged: boolean;
}): ReactElement {
  return (
    <Stack gap={4}>
      <Group justify="space-between" align="flex-start" gap="xs">
        <Text size="sm" fw={600}>
          {option.name}
        </Text>
        <Group gap="xs" maw="100%">
          {isChanged && (
            <Badge size="xs" variant="light">
              Changed
            </Badge>
          )}
          <Text
            size="sm"
            {...(!isChanged && { c: "dimmed" })}
            style={{ overflowWrap: "anywhere" }}
          >
            {text}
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
  const [onlyChanged, setOnlyChanged] = useState<boolean>(false);

  if (error !== null) return <Alert color="red">{error}</Alert>;
  if (form === null) return <PartLoader />;

  const describe = (option: GameOption): string =>
    describeOption(option, values[option.key]);
  /** Many files have every option, also those that are as usual. */
  const isChanged = (option: GameOption): boolean =>
    describe(option) !== describeOption(option, undefined);

  const groups: OptionGroup[] = onlyChanged
    ? form.groups
        .map((group: OptionGroup): OptionGroup => ({
          ...group,
          options: group.options.filter(isChanged),
        }))
        .filter(({ options }: OptionGroup): boolean => options.length > 0)
    : form.groups;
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
      <Switch
        label="Only what was changed"
        checked={onlyChanged}
        onChange={(event: ChangeEvent<HTMLInputElement>): void =>
          setOnlyChanged(event.currentTarget.checked)
        }
      />
      {groups.length === 0 ? (
        <Text size="sm" c="dimmed">
          Every option is as usual.
        </Text>
      ) : (
        <OptionGroups
          // Opens the groups again, as others are left.
          key={String(onlyChanged)}
          groups={groups}
          opened={groups
            .filter(({ isCollapsed }) => onlyChanged || !isCollapsed)
            .map(({ name }: OptionGroup): string => name)}
          describeGroup={(options: GameOption[]): string => {
            const changed: number = options.filter(isChanged).length;
            return onlyChanged || changed === 0
              ? ""
              : `, ${String(changed)} changed`;
          }}
          renderOption={(option: GameOption): ReactElement => (
            <OptionText
              key={option.key}
              option={option}
              text={describe(option)}
              isChanged={isChanged(option)}
            />
          )}
        />
      )}
      {unknown.length > 0 && (
        <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          Only in the YAML: {unknown.join(", ")}.
        </Text>
      )}
    </Stack>
  );
}
