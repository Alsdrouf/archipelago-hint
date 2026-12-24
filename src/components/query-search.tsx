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
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";

import { QueryTags, TAGGED_INPUT_STYLE } from "@/components/query-tags";
import { SavedFilters } from "@/components/saved-filters";
import {
  getQuerySuggestions,
  getReplacements,
  isReadyForSpace,
  removeFilter,
  type QueryContext,
  type QuerySuggestion,
  type QuerySuggestions,
} from "@/lib/hint-query";
import type { FilterKind } from "@/lib/saved-filters";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";
import type { Query } from "@/lib/use-query";

export type QueryExample = { label: string; query: string };

type QuerySearchProps = {
  /** Which saved filters to show. */
  kind: FilterKind;
  query: Query;
  context: QueryContext;
  placeholder: string;
  examples: readonly QueryExample[];
  /** What the search leaves out by itself. */
  note?: string;
};

/** A search field with filters as tags, suggestions and example queries. */
export function QuerySearch({
  kind,
  query: { text: query, error, setText: onChange },
  context,
  placeholder,
  examples,
  note,
}: QuerySearchProps): ReactElement {
  const input: RefObject<HTMLInputElement | null> =
    useRef<HTMLInputElement>(null);
  const tags: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  /** The text right after a space was added for the user, to take it back. */
  const autoSpaced: RefObject<string | null> = useRef<string | null>(null);
  const [caret, setCaret] = useState<number>(0);
  /** Where the field was clicked, until the text changes or the caret moves. */
  const [clickedAt, setClickedAt] = useState<number | null>(null);
  const combobox: ComboboxStore = useCombobox({
    onDropdownOpen: (): void => more.reset(),
    onDropdownClose: (): void => {
      combobox.resetSelectedOption();
      more.reset();
    },
  });
  const replacements: QuerySuggestions | null = useMemo(
    (): QuerySuggestions | null =>
      clickedAt === caret ? getReplacements(query, caret, context) : null,
    [clickedAt, query, caret, context],
  );
  const suggestions: QuerySuggestions = useMemo(
    (): QuerySuggestions => getQuerySuggestions(query, caret, context),
    [query, caret, context],
  );
  const { start, end, options }: QuerySuggestions = replacements ?? suggestions;
  const more: MoreOptions = useMoreOptions(
    `${String(start)}-${String(end)} ${query}`,
  );
  const opened: boolean = combobox.dropdownOpened && options.length > 0;

  /** Long queries scroll inside the field, so the tags move along. */
  function alignTags(): void {
    if (!input.current || !tags.current) return;
    tags.current.style.transform = `translateX(${String(-input.current.scrollLeft)}px)`;
  }

  // A query that gets shorter can move without a scroll event.
  useLayoutEffect(alignTags, [query]);

  function replace(next: string, nextCaret: number): void {
    // The caret can only be placed once the field holds the new text.
    flushSync((): void => {
      onChange(next);
      setCaret(nextCaret);
      setClickedAt(null);
    });
    input.current?.setSelectionRange(nextCaret, nextCaret);
  }

  /** Adds spaces while typing, so "status:blocked" becomes "status: blocked ". */
  function type(value: string, position: number): void {
    const before: string = value.slice(0, position - 1);
    const typed: string = value.slice(position - 1, position);
    const after: string = value.slice(position);
    const isOneCharacter: boolean =
      position > 0 && query === before + after && typed !== "";
    const followsAutoSpace: boolean =
      isOneCharacter && autoSpaced.current === query && before.endsWith(" ");
    autoSpaced.current = null;

    if (followsAutoSpace && typed === " ") {
      // The user typed the space that was already added.
      replace(query, position - 1);
    } else if (followsAutoSpace && typed === ")") {
      replace(`${before.slice(0, -1)})${after}`, position - 1);
    } else if (isOneCharacter && isReadyForSpace(value, position, context)) {
      const next: string = `${before}${typed} ${after}`;
      replace(next, position + 1);
      autoSpaced.current = next;
    } else {
      onChange(value);
      setCaret(position);
    }
  }

  function complete(insert: string): void {
    const rest: string = query.slice(end);
    const next: string =
      query.slice(0, start) +
      (/^\s/.test(rest) ? insert.trimEnd() : insert) +
      rest;
    const nextCaret: number =
      next.length - rest.length + (/^\s/.test(rest) ? 1 : 0);
    replace(next, nextCaret);
    combobox.resetSelectedOption();
    if (replacements) combobox.closeDropdown();
    else combobox.openDropdown();
  }

  function remove(filterStart: number): void {
    const next: string = removeFilter(query, filterStart);
    onChange(next);
    setCaret(next.length);
    combobox.closeDropdown();
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const { value, selectionStart }: HTMLInputElement = event.currentTarget;
    const position: number = selectionStart ?? value.length;
    setClickedAt(null);
    const { nativeEvent }: { nativeEvent: Event } = event;
    if (nativeEvent instanceof InputEvent && nativeEvent.isComposing) {
      // Changing the text now would confuse keyboards that compose words.
      autoSpaced.current = null;
      onChange(value);
      setCaret(position);
    } else {
      type(value, position);
    }
    combobox.resetSelectedOption();
    combobox.openDropdown();
  }

  function handleClick(event: MouseEvent<HTMLInputElement>): void {
    const { selectionStart, selectionEnd }: HTMLInputElement =
      event.currentTarget;
    // Selecting text with the mouse is not a click on a filter.
    const isSelecting: boolean = selectionStart !== selectionEnd;
    setCaret(selectionStart ?? query.length);
    setClickedAt(isSelecting ? null : selectionStart);
    combobox.resetSelectedOption();
    combobox.openDropdown();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter" && combobox.getSelectedOptionIndex() < 0) {
      // The search can be inside a form, which must not be sent.
      event.preventDefault();
      combobox.closeDropdown();
      return;
    }
    const first: QuerySuggestion | undefined = options[0];
    if (event.key !== "Tab" || event.shiftKey || !opened || !first) return;
    // Tab only completes what is being typed, and otherwise moves on.
    const highlighted: QuerySuggestion | undefined =
      options[combobox.getSelectedOptionIndex()];
    if (!highlighted && (replacements || start === end)) return;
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
            placeholder={placeholder}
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
            onClick={handleClick}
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
            <ScrollArea.Autosize
              mah={280}
              type="auto"
              {...more.scrollAreaProps}
            >
              {options
                .slice(0, more.limit)
                .map((option: QuerySuggestion): ReactElement => (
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
                ))}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      <Group gap="xs">
        {examples.map((example: QueryExample): ReactElement => (
          <Button
            key={example.label}
            size="compact-xs"
            variant={query === example.query ? "light" : "default"}
            aria-pressed={query === example.query}
            onClick={(): void => onChange(example.query)}
          >
            {example.label}
          </Button>
        ))}
        <SavedFilters
          kind={kind}
          query={query}
          canSave={
            query.trim() !== "" &&
            error === null &&
            !examples.some(
              (example: QueryExample): boolean =>
                example.query === query.trim(),
            )
          }
          onPick={onChange}
        />
        {note && (
          <Text size="xs" c="dimmed">
            {note}
          </Text>
        )}
      </Group>
    </Stack>
  );
}
