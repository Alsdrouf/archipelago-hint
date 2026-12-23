"use client";

import { Button, Group } from "@mantine/core";
import type { Client } from "archipelago.js";
import {
  useMemo,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { CommandInput } from "@/components/command-input";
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
  const suggestions: Suggestion[] = useMemo(
    (): Suggestion[] => getSuggestions(text, client),
    [text, client],
  );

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
    onSent();
  }

  return (
    <form onSubmit={handleSubmit}>
      <Group gap="xs" align="flex-start" wrap="nowrap">
        <CommandInput
          flex={1}
          aria-label="Message or command"
          placeholder="Send a message, or type ! for commands"
          value={text}
          error={error}
          suggestions={suggestions}
          onChange={(value: string): void => {
            setText(value);
            setError(null);
          }}
        />
        <Button type="submit" disabled={!text.trim()}>
          Send
        </Button>
      </Group>
    </form>
  );
}
