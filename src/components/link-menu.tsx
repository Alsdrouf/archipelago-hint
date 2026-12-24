"use client";

import {
  Button,
  Combobox,
  Group,
  Paper,
  ScrollArea,
  Text,
  useCombobox,
  type ComboboxStore,
} from "@mantine/core";
import { useClickOutside } from "@mantine/hooks";
import {
  useEffect,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { HintSummary } from "@/components/hint-summary";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintId } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";

export const LINK_MENU_WIDTH: number = 340;
export const LINK_MENU_HEIGHT: number = 330;

/** A soft highlight, as the usual blue would hide the item and player colours. */
const HIGHLIGHT_STYLE: Record<`--${string}`, string> = {
  "--mantine-primary-color-filled": "var(--mantine-color-default-hover)",
  "--mantine-primary-color-contrast": "var(--mantine-color-text)",
};

/** A way to ask the server, or why that is not possible. */
export type LinkMenuAsk =
  { label: string; onAsk: (search: string) => void } | string;

type LinkMenuProps = {
  title: string;
  /** The hint that the arrow was drawn from. */
  hint: LinkedHint;
  /** Shown when there is nothing to pick. */
  emptyText: string;
  hints: readonly LinkedHint[];
  self: { slot: number };
  /** Where to open, inside the map. */
  left: number;
  top: number;
  onPick: (id: HintId) => void;
  /** Asks the server for a hint that isn't there yet, given what was typed. */
  ask: LinkMenuAsk;
  onClose: () => void;
};

/** Picks the hint at the other end of an arrow. */
export function LinkMenu({
  title,
  hint: drawnFrom,
  emptyText,
  hints,
  self,
  left,
  top,
  onPick,
  ask,
  onClose,
}: LinkMenuProps): ReactElement {
  const [search, setSearch] = useState<string>("");
  const more: MoreOptions = useMoreOptions(search);
  const combobox: ComboboxStore = useCombobox({ defaultOpened: true });
  // The map keeps mouse events to itself, but not pointer events.
  const container: RefObject<HTMLDivElement | null> =
    useClickOutside<HTMLDivElement>(onClose, ["pointerdown"]);
  const words: string[] = search.toLowerCase().split(/\s+/);
  const matches: LinkedHint[] = hints.filter(
    ({ item, location, receiver, finder }: LinkedHint): boolean => {
      const text: string =
        `${item} ${location} ${receiver.name} ${finder.name}`.toLowerCase();
      return words.every((word: string): boolean => text.includes(word));
    },
  );

  const { selectFirstOption }: ComboboxStore = combobox;
  useEffect((): void => {
    selectFirstOption();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The store is new on each render.
  }, [search]);

  return (
    <Paper
      ref={container}
      withBorder
      shadow="md"
      p="xs"
      pos="absolute"
      w={LINK_MENU_WIDTH}
      maw="100%"
      left={left}
      top={top}
      style={{ zIndex: 11 }}
      role="dialog"
      aria-label={title}
    >
      <Text size="sm" fw={500}>
        {title}
      </Text>
      <Text size="xs" mb={6}>
        <HintSummary hint={drawnFrom} self={self} />
      </Text>
      {hints.length === 0 ? (
        <Text size="sm" c="dimmed">
          {emptyText}
        </Text>
      ) : (
        <Combobox store={combobox} onOptionSubmit={onPick}>
          <Combobox.EventsTarget>
            <Combobox.Search
              autoFocus
              // Escape closes this menu, not the window it may be in.
              data-mantine-stop-propagation
              value={search}
              placeholder="Search hints"
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setSearch(event.currentTarget.value)
              }
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>): void => {
                if (event.key === "Escape") onClose();
              }}
            />
          </Combobox.EventsTarget>
          <Combobox.Options style={HIGHLIGHT_STYLE}>
            <ScrollArea.Autosize
              mah={150}
              type="auto"
              {...more.scrollAreaProps}
            >
              {matches
                .slice(0, more.limit)
                .map((hint: LinkedHint): ReactElement => (
                  <Combobox.Option key={hint.id} value={hint.id}>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Text size="sm">
                        <ColoredPart kind={hint.kind} text={hint.item} />
                      </Text>
                      <HintStateBadge state={hint.state} />
                    </Group>
                    <Text size="xs">
                      for{" "}
                      <ColoredPart
                        {...playerPart(hint.receiver, self, hint.receiver.name)}
                      />
                      , at <ColoredPart kind="location" text={hint.location} />{" "}
                      in{" "}
                      <ColoredPart
                        {...playerPart(hint.finder, self, hint.finder.name)}
                      />
                      &apos;s world
                    </Text>
                  </Combobox.Option>
                ))}
              {matches.length === 0 && (
                <Combobox.Empty>No matching hint</Combobox.Empty>
              )}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox>
      )}
      {typeof ask === "string" ? (
        <Text size="xs" c="dimmed" mt="xs">
          {ask}
        </Text>
      ) : (
        <Button
          size="compact-sm"
          variant="light"
          fullWidth
          mt="xs"
          onClick={(): void => ask.onAsk(search.trim())}
        >
          {ask.label}
        </Button>
      )}
    </Paper>
  );
}
