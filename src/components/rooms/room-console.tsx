"use client";

import {
  COMMAND_MAX,
  type GameForm,
  type LogLine,
  type LogResponse,
  type RoomPlayer,
  type RoomState,
} from "@api/contract";
import {
  Alert,
  Button,
  Code,
  Group,
  ScrollArea,
  Stack,
  Text,
} from "@mantine/core";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
  type SubmitEvent,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { CommandInput } from "@/components/command-input";
import { callApi, errorMessage } from "@/lib/api";
import type { Suggestion } from "@/lib/commands";
import {
  getConsoleSuggestions,
  getNeededGame,
  type GameNames,
} from "@/lib/console-commands";
import {
  createLineReader,
  type ConsoleLine,
  type ConsolePlayer,
  type LineLevel,
} from "@/lib/console-line";
import type { FeedPart } from "@/lib/server-feed";

const REFRESH_MS = 1500;
const MAX_LINES = 1000;
/** How close to the end still counts as reading along. */
const NEAR_END_PX = 40;

/** Numbered, as lines can be printed at the very same time. */
type ShownLine = { number: number; text: string };

const LEVEL_COLORS: Record<LineLevel, string | undefined> = {
  error: "var(--mantine-color-red-text)",
  warning: "light-dark(#8a5a00, #ffd43b)",
  routine: "dimmed",
  normal: undefined,
};

/** One line. Only new ones render, as there can be a thousand. */
const Line = memo(function Line({
  text,
  read,
}: {
  text: string;
  read: (text: string) => ConsoleLine;
}): ReactElement {
  const { level, parts }: ConsoleLine = read(text);
  return (
    <Text span inherit c={LEVEL_COLORS[level]}>
      {parts.map((part: FeedPart, index: number): ReactElement => (
        <ColoredPart key={index} {...part} />
      ))}
      {"\n"}
    </Text>
  );
});

/** The names of a game's items and locations. Null until they are there. */
function useGameNames(game: string | null): GameNames | null {
  const [names, setNames] = useState<Record<string, GameNames>>({});
  const isMissing: boolean = game !== null && !(game in names);

  useEffect((): (() => void) | undefined => {
    if (game === null || !isMissing) return undefined;
    const wanted: string = game;
    const controller: AbortController = new AbortController();
    async function load(): Promise<void> {
      try {
        const { items, locations } = (await callApi(
          "GET",
          `/games/form?name=${encodeURIComponent(wanted)}`,
          { signal: controller.signal },
        )) as GameForm;
        setNames(
          (current: Record<string, GameNames>): Record<string, GameNames> => ({
            ...current,
            [wanted]: {
              items: [...new Set<string>(items)],
              locations: [...new Set<string>(locations)],
            },
          }),
        );
      } catch {
        // This website may not have the game of an imported room. Then the
        // names are typed.
      }
    }
    void load();
    return (): void => controller.abort();
  }, [game, isMissing]);

  return game === null ? null : (names[game] ?? null);
}

/** What the server of a room prints, and a box to type commands in. */
export function RoomConsole({
  roomId,
  state,
  players,
}: {
  roomId: string;
  state: RoomState;
  players: readonly RoomPlayer[];
}): ReactElement {
  const [lines, setLines] = useState<ShownLine[]>([]);
  // As text, since the players are loaded again and again but stay the same.
  const names: string = JSON.stringify(
    players.map(({ slot, name }: RoomPlayer): ConsolePlayer => ({
      slot,
      name,
    })),
  );
  const read = useMemo(
    (): ((text: string) => ConsoleLine) =>
      createLineReader(JSON.parse(names) as ConsolePlayer[]),
    [names],
  );
  const [error, setError] = useState<string | null>(null);
  const [command, setCommand] = useState<string>("");
  const gameNames: GameNames | null = useGameNames(
    getNeededGame(command, players),
  );
  const suggestions: Suggestion[] = useMemo(
    (): Suggestion[] => getConsoleSuggestions(command, players, gameNames),
    [command, players, gameNames],
  );
  const [sending, setSending] = useState<boolean>(false);
  const viewport: RefObject<HTMLDivElement | null> =
    useRef<HTMLDivElement>(null);
  const isAtEnd: RefObject<boolean> = useRef<boolean>(true);

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    let after: string = "";
    let count: number = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load(): Promise<void> {
      try {
        if (!document.hidden) {
          const { lines: added } = (await callApi(
            "GET",
            `/rooms/${roomId}/log?after=${encodeURIComponent(after)}`,
            { signal: controller.signal },
          )) as LogResponse;
          const isFirst: boolean = after === "";
          after = added.at(-1)?.id ?? after;
          if (added.length > 0) {
            const numbered: ShownLine[] = added.map(
              ({ text }: LogLine): ShownLine => ({ number: count++, text }),
            );
            setLines((current: ShownLine[]): ShownLine[] =>
              [...(isFirst ? [] : current), ...numbered].slice(-MAX_LINES),
            );
          }
          setError(null);
        }
      } catch (failure: unknown) {
        if (controller.signal.aborted) return;
        setError(errorMessage(failure));
      }
      if (!controller.signal.aborted) {
        timer = setTimeout((): void => void load(), REFRESH_MS);
      }
    }

    void load();
    return (): void => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [roomId]);

  useEffect((): void => {
    const box: HTMLDivElement | null = viewport.current;
    if (box && isAtEnd.current) box.scrollTop = box.scrollHeight;
  }, [lines]);

  async function send(): Promise<void> {
    if (command.trim() === "" || sending) return;
    setSending(true);
    try {
      await callApi("POST", `/rooms/${roomId}/command`, { body: { command } });
      setCommand("");
      setError(null);
      isAtEnd.current = true;
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Stack>
      <ScrollArea
        h={320}
        type="auto"
        viewportRef={viewport}
        onScrollPositionChange={({ y }: { x: number; y: number }): void => {
          const box: HTMLDivElement | null = viewport.current;
          isAtEnd.current =
            !box || box.scrollHeight - box.clientHeight - y < NEAR_END_PX;
        }}
      >
        <Code
          block
          mih={320}
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        >
          {lines.length > 0
            ? lines.map(({ number, text }: ShownLine): ReactElement => (
                <Line key={number} text={text} read={read} />
              ))
            : "Nothing yet. It starts over each time the room starts."}
        </Code>
      </ScrollArea>
      {error !== null && <Alert color="red">{error}</Alert>}
      <form
        onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
          event.preventDefault();
          void send();
        }}
      >
        <Group gap="xs" align="flex-start">
          <CommandInput
            flex={1}
            aria-label="Command"
            placeholder={
              state === "running" ? "/help" : "Start the room to use commands"
            }
            value={command}
            maxLength={COMMAND_MAX}
            disabled={state !== "running"}
            suggestions={suggestions}
            onChange={setCommand}
          />
          <Button
            type="submit"
            variant="default"
            loading={sending}
            disabled={state !== "running"}
          >
            Send
          </Button>
        </Group>
      </form>
      <Text size="xs" c="dimmed">
        Type / for commands, and press Tab to complete them, with the names of
        players, items and locations. Anything else is a chat message to
        everyone.
      </Text>
    </Stack>
  );
}
