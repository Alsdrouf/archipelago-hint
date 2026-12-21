"use client";

import {
  Box,
  Button,
  Group,
  Paper,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { Client } from "archipelago.js";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { MessageInput } from "@/components/message-input";
import { useAddressState } from "@/lib/address";
import type {
  FeedCategory,
  FeedMessage,
  FeedPart,
  ServerFeed,
} from "@/lib/server-feed";

type FeedFilter = "all" | Exclude<FeedCategory, "other">;

const FILTERS: { value: FeedFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "item", label: "Items" },
  { value: "hint", label: "Hints" },
  { value: "chat", label: "Chat" },
];

/** How close to the end still counts as following the feed. */
const FOLLOW_DISTANCE_PX: number = 24;

const timeFormat: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

type ServerFeedPanelProps = {
  client: Client;
  feed: ServerFeed;
};

export function ServerFeedPanel({
  client,
  feed,
}: ServerFeedPanelProps): ReactElement {
  const messages: readonly FeedMessage[] = useSyncExternalStore(
    feed.subscribe,
    feed.getSnapshot,
    feed.getSnapshot,
  );
  const [filter, setFilter] = useAddressState<FeedFilter>(
    "feed",
    "all",
    FILTERS.map(({ value }: { value: FeedFilter }): FeedFilter => value),
  );
  const [following, setFollowing] = useState<boolean>(true);
  const viewport = useRef<HTMLDivElement>(null);

  const visible: readonly FeedMessage[] =
    filter === "all"
      ? messages
      : messages.filter(
          (message: FeedMessage): boolean => message.category === filter,
        );

  function scrollToEnd(): void {
    viewport.current?.scrollTo({ top: viewport.current.scrollHeight });
  }

  // Keep the newest message in view, unless the reader has scrolled up.
  useLayoutEffect((): void => {
    if (following) scrollToEnd();
  }, [visible, following]);

  function handleScroll(): void {
    const element: HTMLDivElement | null = viewport.current;
    if (!element) return;
    const distance: number =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    setFollowing(distance <= FOLLOW_DISTANCE_PX);
  }

  return (
    <Paper withBorder p="lg" h="100%" display="flex">
      <Stack flex={1} miw={0}>
        <Group justify="space-between">
          <Title order={2} size="h4">
            Server feed
          </Title>
          <SegmentedControl<FeedFilter>
            aria-label="Filter messages"
            size="xs"
            data={FILTERS}
            value={filter}
            onChange={(next: FeedFilter): void => {
              setFilter(next);
              setFollowing(true);
            }}
          />
        </Group>
        {/* Fills the card, which is as tall as the players' one next to it.
            Out of the flow, so that messages don't make the card grow. */}
        <Box pos="relative" flex={1} mih={{ base: 360, md: 440 }}>
          <ScrollArea
            pos="absolute"
            inset={0}
            type="auto"
            offsetScrollbars="y"
            viewportRef={viewport}
            viewportProps={{ tabIndex: 0, "aria-label": "Server messages" }}
            onScrollPositionChange={handleScroll}
          >
            {visible.length === 0 ? (
              <Text size="sm" c="dimmed">
                {filter === "all"
                  ? "No messages yet. They appear here as they happen."
                  : "No messages of this kind yet."}
              </Text>
            ) : (
              <Stack gap={6} role="log">
                {visible.map((message: FeedMessage): ReactElement => (
                  <Group
                    key={message.id}
                    gap="sm"
                    wrap="nowrap"
                    align="baseline"
                  >
                    <Text
                      component="time"
                      dateTime={message.receivedAt.toISOString()}
                      size="xs"
                      c="dimmed"
                      flex="none"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {timeFormat.format(message.receivedAt)}
                    </Text>
                    <Text
                      size="sm"
                      miw={0}
                      style={{
                        overflowWrap: "anywhere",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {message.parts.map(
                        (part: FeedPart, index: number): ReactElement => (
                          <ColoredPart key={index} {...part} />
                        ),
                      )}
                    </Text>
                  </Group>
                ))}
              </Stack>
            )}
          </ScrollArea>
          {!following && (
            <Button
              size="xs"
              pos="absolute"
              bottom={8}
              left="50%"
              style={{ transform: "translateX(-50%)" }}
              onClick={(): void => setFollowing(true)}
            >
              Jump to latest
            </Button>
          )}
        </Box>
        <MessageInput
          client={client}
          onSent={(): void => {
            // Replies to commands belong to no filter, so show everything.
            setFilter("all");
            setFollowing(true);
          }}
        />
      </Stack>
    </Paper>
  );
}
