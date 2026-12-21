"use client";

import {
  Button,
  Combobox,
  Group,
  ScrollArea,
  Text,
  TextInput,
  useCombobox,
  type ComboboxStore,
} from "@mantine/core";
import type { Client } from "archipelago.js";
import {
  useMemo,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { getSuggestions, sendMessage, type Suggestion } from "@/lib/commands";

type MessageInputProps = {
  client: Client;
  onSent: () => void;
};

export function MessageInput({
  client,
  onSent,
}: MessageInputProps): ReactElement {
  const [text, setText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const combobox: ComboboxStore = useCombobox({
    onDropdownClose: (): void => combobox.resetSelectedOption(),
  });

  const suggestions: Suggestion[] = useMemo(
    (): Suggestion[] =>
      getSuggestions(text, client).filter(
        (suggestion: Suggestion): boolean => suggestion.value !== text,
      ),
    [text, client],
  );
  const opened: boolean = combobox.dropdownOpened && suggestions.length > 0;

  function complete(value: string): void {
    setText(value);
    combobox.resetSelectedOption();
    // After a command that takes a name, go straight on to suggesting names.
    if (value.endsWith(" ")) combobox.openDropdown();
    else combobox.closeDropdown();
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    setText(event.currentTarget.value);
    setError(null);
    combobox.resetSelectedOption();
    combobox.openDropdown();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const first: Suggestion | undefined = suggestions[0];
    if (event.key !== "Tab" || event.shiftKey || !opened || !first) return;
    event.preventDefault();
    const highlighted: Suggestion | undefined =
      suggestions[combobox.getSelectedOptionIndex()];
    complete((highlighted ?? first).value);
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!text.trim()) return;
    try {
      sendMessage(client, text);
    } catch {
      setError("Couldn't send the message. Try again.");
      return;
    }
    setText("");
    combobox.closeDropdown();
    onSent();
  }

  return (
    <form onSubmit={handleSubmit}>
      <Group gap="xs" align="flex-start" wrap="nowrap">
        <Combobox
          store={combobox}
          position="top-start"
          onOptionSubmit={complete}
        >
          <Combobox.Target>
            <TextInput
              flex={1}
              aria-label="Message or command"
              placeholder="Send a message, or type ! for commands"
              value={text}
              error={error}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onClick={(): void => combobox.openDropdown()}
              onBlur={(): void => combobox.closeDropdown()}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
            />
          </Combobox.Target>
          <Combobox.Dropdown hidden={suggestions.length === 0}>
            <Combobox.Options>
              <ScrollArea.Autosize mah={240} type="auto">
                {suggestions.map(
                  (suggestion: Suggestion): ReactElement => (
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
                  ),
                )}
              </ScrollArea.Autosize>
            </Combobox.Options>
          </Combobox.Dropdown>
        </Combobox>
        <Button type="submit" disabled={!text.trim()}>
          Send
        </Button>
      </Group>
    </form>
  );
}
