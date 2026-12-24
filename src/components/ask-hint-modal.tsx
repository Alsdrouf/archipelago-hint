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
  useEffectEvent,
  useMemo,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintSummary } from "@/components/hint-summary";
import {
  getHintCommand,
  getNames,
  searchNames,
  sendMessage,
  type NameSource,
} from "@/lib/commands";
import { getHintBudget, type HintBudget } from "@/lib/hint-budget";
import {
  getHintStore,
  toHintPlayer,
  type HintId,
  type RoomHint,
} from "@/lib/hint-store";
import { toFeedPart, type FeedPart } from "@/lib/server-feed";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";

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

/** The server sends every copy of an item at once, right after each other. */
const ANSWER_DELAY_MS: number = 300;

type Hinted = { id: HintId; found: boolean };

/** What the popup starts with. */
export type HintRequest = {
  source: NameSource;
  names: Record<NameSource, string>;
  /** Set when the answer goes on the map. Then only one kind can be asked. */
  link?: {
    /** What the answer gets linked to. */
    hint: RoomHint;
    /** Whether the answer is needed for it, rather than unlocked by it. */
    isNeeded: boolean;
    /** Returns why it couldn't be linked, or null. */
    onHinted: (id: HintId) => string | null;
  };
};

type AskHintFormProps = {
  client: Client;
  request: HintRequest;
  onClose: () => void;
};

function AskHintForm({
  client,
  request: { source: firstSource, names: firstNames, link },
  onClose,
}: AskHintFormProps): ReactElement {
  const [source, setSource] = useState<NameSource>(firstSource);
  const [names, setNames] = useState<Record<NameSource, string>>(firstNames);
  const [error, setError] = useState<string | null>(null);
  /** What the server answered. Null until something is asked. */
  const [answers, setAnswers] = useState<readonly FeedPart[][] | null>(null);
  const isAsked: boolean = answers !== null;
  /** The hints that existed before asking, to recognise the new one. */
  const [earlierIds, setEarlierIds] = useState<ReadonlySet<HintId>>(
    new Set<HintId>(),
  );
  const [linkResult, setLinkResult] = useState<string | null>(null);

  const known: string[] = useMemo(
    (): string[] => [...new Set<string>(getNames(source, client))],
    [source, client],
  );
  const more: MoreOptions = useMoreOptions(`${source} ${names[source]}`);
  const typed: string = names[source].trim();
  // The server guesses at names that are only close, which could waste a hint.
  const picked: string | undefined = known.find(
    (name: string): boolean => name.toLowerCase() === typed.toLowerCase(),
  );

  /** Others can ask for hints at the same moment. */
  const isAnswer = useEffectEvent((item: Item): boolean => {
    const { slot }: { slot: number } = client.players.self;
    if (source === "locations") {
      return item.sender.slot === slot && item.locationName === picked;
    }
    const isForSelf: boolean =
      item.receiver.slot === slot ||
      toHintPlayer(client, item.receiver.slot).members.includes(slot);
    return isForSelf && item.name === picked;
  });
  const linkAnswer = useEffectEvent((hinted: readonly Hinted[]): void => {
    // An item can have several copies, of which the new hint was asked for.
    const best: Hinted | undefined =
      hinted.find(
        ({ id, found }: Hinted): boolean => !found && !earlierIds.has(id),
      ) ??
      hinted.find(({ found }: Hinted): boolean => !found) ??
      hinted[0];
    if (!link || !best) return;
    setLinkResult(link.onHinted(best.id) ?? "Added to the map.");
  });

  useEffect((): (() => void) | undefined => {
    if (!isAsked) return undefined;
    const hinted: Hinted[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const add = (nodes: readonly MessageNode[]): void =>
      setAnswers((previous: readonly FeedPart[][] | null): FeedPart[][] => [
        ...(previous ?? []),
        nodes.map((node: MessageNode): FeedPart => toFeedPart(node, client)),
      ]);
    const onReply = (_text: string, nodes: MessageNode[]): void => add(nodes);
    const onHint = (
      _text: string,
      item: Item,
      found: boolean,
      nodes: MessageNode[],
    ): void => {
      add(nodes);
      if (!isAnswer(item)) return;
      const id: HintId = `${String(item.sender.slot)}:${String(item.locationId)}`;
      hinted.push({ id, found });
      timer ??= setTimeout((): void => linkAnswer(hinted), ANSWER_DELAY_MS);
    };
    client.messages.on("userCommand", onReply).on("itemHinted", onHint);
    return (): void => {
      clearTimeout(timer);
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
    setEarlierIds(
      new Set<HintId>(
        getHintStore(client)
          .getSnapshot()
          .hints.map(({ id }: { id: HintId }): HintId => id),
      ),
    );
    setLinkResult(null);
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
        {linkResult !== null && <Text size="sm">{linkResult}</Text>}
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
        {link ? (
          <div>
            <Text size="sm">
              <HintSummary hint={link.hint} self={client.players.self} />
            </Text>
            <Text size="sm">
              {link.isNeeded
                ? "Ask for an item needed to get there. It is then linked on the map."
                : "Ask about a location this item unlocks. It is then linked on the map."}
            </Text>
          </div>
        ) : (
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
        )}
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
            searchNames(known, search)
              .slice(0, more.limit)
              .map((name: string): ComboboxItem => ({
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
          scrollAreaProps={more.scrollAreaProps}
          onDropdownOpen={more.reset}
          onDropdownClose={more.reset}
          // Otherwise the page behind scrolls when a suggestion is highlighted.
          comboboxProps={{ floatingStrategy: "fixed" }}
          selectFirstOptionOnChange
          openOnFocus={typed !== "" && picked === undefined}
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
  /** Closed when null. */
  request: HintRequest | null;
  onClose: () => void;
};

/** Asks the server for a hint about a location, or about an item instead. */
export function AskHintModal({
  client,
  request,
  onClose,
}: AskHintModalProps): ReactElement {
  return (
    <Modal
      // Inside another window, Escape closes only this one.
      stackId="ask-hint"
      opened={request !== null}
      onClose={onClose}
      title="Ask for a hint"
      size="lg"
    >
      {request !== null && (
        <AskHintForm client={client} request={request} onClose={onClose} />
      )}
    </Modal>
  );
}
