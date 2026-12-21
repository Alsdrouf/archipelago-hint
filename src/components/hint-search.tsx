"use client";

import {
  Box,
  Button,
  CloseButton,
  Combobox,
  Group,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  useCombobox,
  type ComboboxStore,
} from "@mantine/core";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";

import { QueryTags, TAGGED_INPUT_STYLE } from "@/components/query-tags";
import {
  getQuerySuggestions,
  removeFilter,
  type QueryContext,
  type QuerySuggestion,
  type QuerySuggestions,
} from "@/lib/hint-query";

const CAN_DO: string = "status: open and inTheWorldOf: me";
const WAITING: string = "status: blocked and itemFor: me";

const EXAMPLES: readonly { label: string; query: string }[] = [
  { label: "What I can do", query: CAN_DO },
  { label: "My blocked items", query: WAITING },
  { label: "Both", query: `(${CAN_DO}) or (${WAITING})` },
  { label: "Priorities", query: "priority: any" },
];

type HintSearchProps = {
  query: string;
  error: string | null;
  context: QueryContext;
  onChange: (query: string) => void;
};

export function HintSearch({
  query,
  error,
  context,
  onChange,
}: HintSearchProps): ReactElement {
  const input: RefObject<HTMLInputElement | null> =
    useRef<HTMLInputElement>(null);
  const tags: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<number>(0);
  const combobox: ComboboxStore = useCombobox({
    onDropdownClose: (): void => combobox.resetSelectedOption(),
  });
  const { start, end, options }: QuerySuggestions = useMemo(
    (): QuerySuggestions => getQuerySuggestions(query, caret, context),
    [query, caret, context],
  );
  const opened: boolean = combobox.dropdownOpened && options.length > 0;

  /** Long queries scroll inside the field, so the tags move along. */
  function alignTags(): void {
    if (!input.current || !tags.current) return;
    tags.current.style.transform = `translateX(${String(-input.current.scrollLeft)}px)`;
  }

  // A query that gets shorter can move without a scroll event.
  useLayoutEffect(alignTags, [query]);

  function complete(insert: string): void {
    const rest: string = query.slice(end);
    const next: string =
      query.slice(0, start) +
      (/^\s/.test(rest) ? insert.trimEnd() : insert) +
      rest;
    const nextCaret: number =
      next.length - rest.length + (/^\s/.test(rest) ? 1 : 0);
    // The caret can only be placed once the field holds the new text.
    flushSync((): void => {
      onChange(next);
      setCaret(nextCaret);
    });
    input.current?.setSelectionRange(nextCaret, nextCaret);
    combobox.resetSelectedOption();
    combobox.openDropdown();
  }

  function remove(filterStart: number): void {
    const next: string = removeFilter(query, filterStart);
    onChange(next);
    setCaret(next.length);
    combobox.closeDropdown();
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const { value, selectionStart }: HTMLInputElement = event.currentTarget;
    onChange(value);
    setCaret(selectionStart ?? value.length);
    combobox.resetSelectedOption();
    combobox.openDropdown();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter" && combobox.getSelectedOptionIndex() < 0) {
      combobox.closeDropdown();
      return;
    }
    const first: QuerySuggestion | undefined = options[0];
    if (event.key !== "Tab" || event.shiftKey || !opened || !first) return;
    // With nothing typed yet, Tab keeps moving to the next control.
    const highlighted: QuerySuggestion | undefined =
      options[combobox.getSelectedOptionIndex()];
    if (!highlighted && start === end) return;
    event.preventDefault();
    complete((highlighted ?? first).insert);
  }

  return (
    <Stack gap="xs">
      <Combobox store={combobox} onOptionSubmit={complete}>
        <Combobox.Target>
          <TextInput
            ref={input}
            label="Search"
            placeholder="Type a name, or a filter such as status: open"
            value={query}
            // An unfinished query is not a mistake while suggestions are open.
            error={opened ? null : error}
            onChange={handleChange}
            onSelect={(event: SyntheticEvent<HTMLInputElement>): void =>
              setCaret(event.currentTarget.selectionStart ?? query.length)
            }
            onKeyDown={handleKeyDown}
            onScroll={alignTags}
            inputContainer={(field: ReactNode): ReactElement => (
              <Box pos="relative">
                {field}
                <QueryTags
                  ref={tags}
                  query={query}
                  context={context}
                  onRemove={remove}
                />
              </Box>
            )}
            styles={{ input: TAGGED_INPUT_STYLE }}
            onClick={(): void => combobox.openDropdown()}
            onBlur={(): void => combobox.closeDropdown()}
            rightSection={
              query && (
                <CloseButton
                  size="sm"
                  aria-label="Clear search"
                  onClick={(): void => {
                    onChange("");
                    setCaret(0);
                    input.current?.focus();
                  }}
                />
              )
            }
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
        </Combobox.Target>
        <Combobox.Dropdown hidden={options.length === 0}>
          <Combobox.Options>
            <ScrollArea.Autosize mah={280} type="auto">
              {options.map(
                (option: QuerySuggestion): ReactElement => (
                  <Combobox.Option key={option.insert} value={option.insert}>
                    <Text span size="sm" fw={500}>
                      {option.label}
                    </Text>
                    {option.description && (
                      <Text span size="xs" c="dimmed" ml="xs">
                        {option.description}
                      </Text>
                    )}
                  </Combobox.Option>
                ),
              )}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      <Group gap="xs">
        {EXAMPLES.map(
          (example: { label: string; query: string }): ReactElement => (
            <Button
              key={example.label}
              size="compact-xs"
              variant={query === example.query ? "light" : "default"}
              aria-pressed={query === example.query}
              onClick={(): void => onChange(example.query)}
            >
              {example.label}
            </Button>
          ),
        )}
        <Text size="xs" c="dimmed">
          Found hints are hidden unless you add status: found or status: any.
        </Text>
      </Group>
    </Stack>
  );
}
