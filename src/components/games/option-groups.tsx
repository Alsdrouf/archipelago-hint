"use client";

import type { GameOption, OptionGroup } from "@api/contract";
import { Accordion, Group, Stack, Switch, Text } from "@mantine/core";
import { useMemo, useState, type ChangeEvent, type ReactElement } from "react";

import { QuerySearch, type QueryExample } from "@/components/query-search";
import { isChanged } from "@/lib/describe-option";
import type { QueryContext } from "@/lib/hint-query";
import {
  createOptionContext,
  searchOptions,
  type OptionValues,
} from "@/lib/option-query";
import { useLocalQuery, type Query } from "@/lib/use-query";

const EXAMPLES: readonly QueryExample[] = [
  { label: "Numbers", query: "type: number" },
  { label: "Lists", query: "type: list" },
  { label: "Random", query: "value: random" },
];

type OptionGroupsProps = {
  groups: OptionGroup[];
  /** What is in the YAML, to search in. */
  values: OptionValues;
  /** The names of the groups that are open at first. */
  opened: string[];
  renderOption: (option: GameOption) => ReactElement;
};

/** The options of a game in their groups, or those that are searched for. */
export function OptionGroups({
  groups,
  values,
  opened,
  renderOption,
}: OptionGroupsProps): ReactElement {
  const context: QueryContext = useMemo(
    (): QueryContext => createOptionContext(groups, values),
    [groups, values],
  );
  const query: Query = useLocalQuery("", context);
  const text: string = query.appliedText.trim();
  // With the values of when it was searched, as an option would otherwise
  // disappear while it is being changed.
  const [searched, setSearched] = useState({
    text,
    onlyChanged: false,
    values,
  });
  const { onlyChanged } = searched;
  if (searched.text !== text) setSearched({ text, onlyChanged, values });

  const isSearching: boolean = text !== "" || onlyChanged;
  const shown: OptionGroup[] = isSearching
    ? searchOptions(groups, query.applied, searched.values, onlyChanged)
    : groups;
  const totals = new Map<string, number>(
    groups.map(({ name, options }: OptionGroup): [string, number] => [
      name,
      options.length,
    ]),
  );
  return (
    <>
      <QuerySearch
        kind="options"
        query={query}
        context={context}
        placeholder="Type a name, or a filter such as type: number"
        examples={EXAMPLES}
      />
      <Switch
        label="Only what was changed"
        checked={onlyChanged}
        onChange={(event: ChangeEvent<HTMLInputElement>): void =>
          setSearched({
            text,
            onlyChanged: event.currentTarget.checked,
            values,
          })
        }
      />
      {shown.length === 0 && isSearching && (
        <Text size="sm" c="dimmed">
          {text === ""
            ? "Every option is as usual."
            : "No option matches this search."}
        </Text>
      )}
      <Accordion
        // Each search opens everything that it found.
        key={`${String(onlyChanged)} ${text}`}
        multiple
        variant="separated"
        defaultValue={
          isSearching
            ? shown.map(({ name }: OptionGroup): string => name)
            : opened
        }
        keepMounted={false}
      >
        {shown.map(({ name, options }: OptionGroup): ReactElement => {
          const changed: number = options.filter(
            (option: GameOption): boolean =>
              isChanged(option, values[option.key]),
          ).length;
          const total: number = totals.get(name) ?? options.length;
          return (
            <Accordion.Item key={name} value={name}>
              <Accordion.Control>
                <Group gap="xs">
                  <Text size="sm" fw={600}>
                    {name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {options.length < total && `${String(options.length)} of `}
                    {total} {total === 1 ? "option" : "options"}
                    {changed > 0 && `, ${String(changed)} changed`}
                  </Text>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="lg">{options.map(renderOption)}</Stack>
              </Accordion.Panel>
            </Accordion.Item>
          );
        })}
      </Accordion>
    </>
  );
}
