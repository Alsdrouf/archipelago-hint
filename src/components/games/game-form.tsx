"use client";

import type { GameForm as Form, GameOption, OptionGroup } from "@api/contract";
import {
  Accordion,
  Alert,
  Group,
  Loader,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";

import { OptionField } from "@/components/games/option-field";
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

function matches(option: GameOption, search: string): boolean {
  return `${option.name} ${option.key}`.toLowerCase().includes(search);
}

/** The settings of a game as a form. The YAML stays the only place that has them. */
export function GameForm({
  yaml,
  settings: { game, name, values },
  onChange,
}: GameFormProps): ReactElement {
  const { data: form, error }: ApiData<Form> = useApi<Form>(
    `/games/form?name=${encodeURIComponent(game)}`,
  );
  const [search, setSearch] = useState<string>("");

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

  const wanted: string = search.trim().toLowerCase();
  const field = (option: GameOption): ReactElement => (
    <OptionField
      key={option.key}
      option={option}
      raw={values[option.key]}
      names={form}
      onChange={change}
    />
  );
  const found: GameOption[] =
    wanted === ""
      ? []
      : form.groups.flatMap(({ options }: OptionGroup): GameOption[] =>
          options.filter((option): boolean => matches(option, wanted)),
        );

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
      <TextInput
        aria-label="Search the options"
        placeholder="Search the options"
        value={search}
        onChange={(event: ChangeEvent<HTMLInputElement>): void =>
          setSearch(event.currentTarget.value)
        }
      />
      {wanted !== "" ? (
        <Stack gap="lg">
          {found.map(field)}
          {found.length === 0 && (
            <Text size="sm" c="dimmed">
              No option has this name.
            </Text>
          )}
        </Stack>
      ) : (
        <Accordion
          multiple
          variant="separated"
          defaultValue={form.groups
            .filter(({ isCollapsed }, index) => index === 0 && !isCollapsed)
            .map((group): string => group.name)}
          keepMounted={false}
        >
          {form.groups.map(
            ({ name: group, options }: OptionGroup): ReactElement => {
              const changed: number = options.filter(
                ({ key }): boolean => values[key] !== undefined,
              ).length;
              return (
                <Accordion.Item key={group} value={group}>
                  <Accordion.Control>
                    <Group gap="xs">
                      <Text size="sm" fw={600}>
                        {group}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {options.length} options
                        {changed > 0 && `, ${String(changed)} set`}
                      </Text>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap="lg">{options.map(field)}</Stack>
                  </Accordion.Panel>
                </Accordion.Item>
              );
            },
          )}
        </Accordion>
      )}
    </Stack>
  );
}
