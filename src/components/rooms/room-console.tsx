"use client";

import {
  COMMAND_MAX,
  type LogLine,
  type LogResponse,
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
  TextInput,
} from "@mantine/core";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
  type RefObject,
  type SubmitEvent,
} from "react";

import { callApi, errorMessage } from "@/lib/api";

const REFRESH_MS = 1500;
const MAX_LINES = 1000;
/** How close to the end still counts as reading along. */
const NEAR_END_PX = 40;

/** What the server of a room prints, and a box to type commands in. */
export function RoomConsole({
  roomId,
  state,
}: {
  roomId: string;
  state: RoomState;
}): ReactElement {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [command, setCommand] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const viewport: RefObject<HTMLDivElement | null> =
    useRef<HTMLDivElement>(null);
  const isAtEnd: RefObject<boolean> = useRef<boolean>(true);

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    let after: string = "";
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
            setLines((current: LogLine[]): LogLine[] =>
              [...(isFirst ? [] : current), ...added].slice(-MAX_LINES),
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
            ? lines.map(({ text }: LogLine): string => text).join("\n")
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
          <TextInput
            flex={1}
            aria-label="Command"
            placeholder={
              state === "running" ? "/help" : "Start the room to use commands"
            }
            value={command}
            maxLength={COMMAND_MAX}
            disabled={state !== "running"}
            autoComplete="off"
            spellCheck={false}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setCommand(event.currentTarget.value)
            }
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
        Commands start with /, such as /players or /send Alice Sword. Anything
        else is a chat message to everyone.
      </Text>
    </Stack>
  );
}
