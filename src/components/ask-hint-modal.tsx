"use client";

import {
  Autocomplete,
  Button,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  type ComboboxItem,
} from "@mantine/core";
import type { Client, Item, MessageNode } from "archipelago.js";
import {
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import {
  getHintCommand,
  getNames,
  searchNames,
  sendMessage,
  type NameSource,
} from "@/lib/commands";
import { getHintBudget, type HintBudget } from "@/lib/hint-budget";
import { toFeedPart, type FeedPart } from "@/lib/server-feed";

const SOURCES: { value: NameSource; label: string }[] = [
  { value: "items", label: "Where an item is" },
  { value: "locations", label: "What a location holds" },
];

function describeBudget({ available }: HintBudget): string {
  if (available === null) return "Hints are free in this room.";
  if (available === 0) {
    return "You can't afford a new hint yet, so the server will only repeat hints you already have.";
  }
  return `You can afford ${String(available)} ${available === 1 ? "hint" : "hints"}. A new one uses one of them.`;
}

type AskHintFormProps = {
  client: Client;
  location: string;
  onClose: () => void;
};

function AskHintForm({
  client,
  location,
  onClose,
}: AskHintFormProps): ReactElement {
  const [source, setSource] = useState<NameSource>("items");
  const [names, setNames] = useState<Record<NameSource, string>>({
    locations: location,
    items: "",
  });
  const [error, setError] = useState<string | null>(null);
  /** What the server answered. Null until something is asked. */
  const [answers, setAnswers] = useState<readonly FeedPart[][] | null>(null);
  const isAsked: boolean = answers !== null;

  const known: string[] = useMemo(
    (): string[] => [...new Set<string>(getNames(source, client))],
    [source, client],
  );
  const typed: string = names[source].trim();
  // The server guesses at names that are only close, which could waste a hint.
  const picked: string | undefined = known.find(
    (name: string): boolean => name.toLowerCase() === typed.toLowerCase(),
  );

  useEffect((): (() => void) | undefined => {
    if (!isAsked) return undefined;
    const add = (nodes: readonly MessageNode[]): void =>
      setAnswers((previous: readonly FeedPart[][] | null): FeedPart[][] => [
        ...(previous ?? []),
        nodes.map((node: MessageNode): FeedPart => toFeedPart(node, client)),
      ]);
    const onReply = (_text: string, nodes: MessageNode[]): void => add(nodes);
    const onHint = (
      _text: string,
      _item: Item,
      _found: boolean,
      nodes: MessageNode[],
    ): void => add(nodes);
    client.messages.on("userCommand", onReply).on("itemHinted", onHint);
    return (): void => {
      client.messages.off("userCommand", onReply).off("itemHinted", onHint);
    };
  }, [isAsked, client]);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (picked === undefined) return;
    try {
      sendMessage(client, getHintCommand(source, picked));
    } catch {
      setError("Couldn't send it. Try again.");
      return;
    }
    setAnswers([]);
  }

  if (answers) {
    return (
      <Stack>
        <Text size="sm">
          Asked for <ColoredPart kind="text" text={picked ?? typed} />.
        </Text>
        <Paper withBorder p="sm" aria-live="polite">
          <Stack gap={6}>
            {answers.length === 0 && (
              <Text size="sm" c="dimmed">
                Waiting for the server&apos;s answer…
              </Text>
            )}
            {answers.map((parts: FeedPart[], index: number): ReactElement => (
              <Text
                key={index}
                size="sm"
                style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
              >
                {parts.map(
                  (part: FeedPart, partIndex: number): ReactElement => (
                    <ColoredPart key={partIndex} {...part} />
                  ),
                )}
              </Text>
            ))}
          </Stack>
        </Paper>
        <Group justify="flex-end">
          <Button variant="default" onClick={(): void => setAnswers(null)}>
            Ask for another
          </Button>
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <Stack>
        <SegmentedControl<NameSource>
          aria-label="What to ask"
          fullWidth
          data={SOURCES}
          value={source}
          onChange={(next: NameSource): void => {
            setSource(next);
            setError(null);
          }}
        />
        <Autocomplete
          key={source}
          label={source === "locations" ? "Location" : "Item"}
          placeholder="Start typing a name"
          data={known}
          value={names[source]}
          onChange={(value: string): void => {
            setNames({ ...names, [source]: value });
            setError(null);
          }}
          filter={({ search }: { search: string }): ComboboxItem[] =>
            searchNames(known, search).map((name: string): ComboboxItem => ({
              value: name,
              label: name,
            }))
          }
          error={
            error ??
            (typed && picked === undefined
              ? "Pick a full name from the list."
              : null)
          }
          selectFirstOptionOnChange
          openOnFocus={false}
          clearable
          data-autofocus
        />
        <Text size="xs" c="dimmed">
          {describeBudget(getHintBudget(client.room))} The room sees the request
          in chat.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={picked === undefined}>
            Ask for this hint
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

type AskHintModalProps = {
  client: Client;
  /** The location to start with. Closed when null. */
  location: string | null;
  onClose: () => void;
};

/** Asks the server for a hint about a location, or about an item instead. */
export function AskHintModal({
  client,
  location,
  onClose,
}: AskHintModalProps): ReactElement {
  return (
    <Modal
      opened={location !== null}
      onClose={onClose}
      title="Ask for a hint"
      size="lg"
    >
      {location !== null && (
        <AskHintForm client={client} location={location} onClose={onClose} />
      )}
    </Modal>
  );
}
