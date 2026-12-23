"use client";

import type { GameOption, OptionGroup } from "@api/contract";
import { Accordion, Group, Stack, Text, TextInput } from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

type OptionGroupsProps = {
  groups: OptionGroup[];
  /** The names of the groups that are open at first. */
  opened: string[];
  /** Says more about a group, after how many options it has. */
  describeGroup: (options: GameOption[]) => string;
  renderOption: (option: GameOption) => ReactElement;
};

function matches(option: GameOption, search: string): boolean {
  return `${option.name} ${option.key}`.toLowerCase().includes(search);
}

/** The options of a game in their groups, or those that are searched for. */
export function OptionGroups({
  groups,
  opened,
  describeGroup,
  renderOption,
}: OptionGroupsProps): ReactElement {
  const [search, setSearch] = useState<string>("");
  const wanted: string = search.trim().toLowerCase();
  const found: GameOption[] =
    wanted === ""
      ? []
      : groups.flatMap(({ options }: OptionGroup): GameOption[] =>
          options.filter((option): boolean => matches(option, wanted)),
        );
  return (
    <>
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
          {found.map(renderOption)}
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
          defaultValue={opened}
          keepMounted={false}
        >
          {groups.map(({ name, options }: OptionGroup): ReactElement => (
            <Accordion.Item key={name} value={name}>
              <Accordion.Control>
                <Group gap="xs">
                  <Text size="sm" fw={600}>
                    {name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {options.length}{" "}
                    {options.length === 1 ? "option" : "options"}
                    {describeGroup(options)}
                  </Text>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="lg">{options.map(renderOption)}</Stack>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      )}
    </>
  );
}
