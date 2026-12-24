"use client";

import {
  Combobox,
  ScrollArea,
  Text,
  TextInput,
  useCombobox,
  type ComboboxStore,
  type TextInputProps,
} from "@mantine/core";
import type { ChangeEvent, KeyboardEvent, ReactElement } from "react";

import type { Suggestion } from "@/lib/commands";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";

type CommandInputProps = Omit<
  TextInputProps,
  "value" | "onChange" | "onKeyDown" | "onClick" | "onBlur"
> & {
  value: string;
  onChange: (value: string) => void;
  /** What the text can become. */
  suggestions: readonly Suggestion[];
};

/** A box for messages and commands, which Tab or a click completes. */
export function CommandInput({
  value,
  onChange,
  suggestions,
  ...props
}: CommandInputProps): ReactElement {
  const combobox: ComboboxStore = useCombobox({
    onDropdownOpen: (): void => more.reset(),
    onDropdownClose: (): void => {
      combobox.resetSelectedOption();
      more.reset();
    },
  });
  const more: MoreOptions = useMoreOptions(value);
  // Nothing to choose if it is already there.
  const shown: Suggestion[] = suggestions.filter(
    (suggestion: Suggestion): boolean => suggestion.value !== value,
  );

  function complete(completed: string): void {
    onChange(completed);
    combobox.resetSelectedOption();
    // After a command that takes a name, go straight on to suggesting names.
    if (completed.endsWith(" ")) combobox.openDropdown();
    else combobox.closeDropdown();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const first: Suggestion | undefined = shown[0];
    if (
      event.key !== "Tab" ||
      event.shiftKey ||
      !combobox.dropdownOpened ||
      !first
    )
      return;
    event.preventDefault();
    const highlighted: Suggestion | undefined =
      shown[combobox.getSelectedOptionIndex()];
    complete((highlighted ?? first).value);
  }

  return (
    <Combobox store={combobox} position="top-start" onOptionSubmit={complete}>
      <Combobox.Target>
        <TextInput
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          {...props}
          value={value}
          onChange={(event: ChangeEvent<HTMLInputElement>): void => {
            onChange(event.currentTarget.value);
            combobox.resetSelectedOption();
            combobox.openDropdown();
          }}
          onKeyDown={handleKeyDown}
          onClick={(): void => combobox.openDropdown()}
          onBlur={(): void => combobox.closeDropdown()}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={shown.length === 0}>
        <Combobox.Options>
          <ScrollArea.Autosize mah={240} type="auto" {...more.scrollAreaProps}>
            {shown
              .slice(0, more.limit)
              .map((suggestion: Suggestion): ReactElement => (
                <Combobox.Option
                  key={suggestion.value}
                  value={suggestion.value}
                >
                  <Text span size="sm" fw={500}>
                    {suggestion.label}
                  </Text>
                  {suggestion.description && (
                    <Text span size="xs" c="dimmed" ml="xs">
                      {suggestion.description}
                    </Text>
                  )}
                </Combobox.Option>
              ))}
          </ScrollArea.Autosize>
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
