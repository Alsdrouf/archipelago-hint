"use client";

import type {
  GameForm,
  PlayerAction,
  PlayerActionResponse,
  RoomDetails,
  RoomPlayer,
} from "@api/contract";
import {
  Alert,
  Autocomplete,
  Button,
  Code,
  Group,
  Menu,
  Modal,
  Stack,
  Text,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { callApi, errorMessage } from "@/lib/api";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";
import { useApi } from "@/lib/use-api";

type ActionName = PlayerAction["action"];

type ActionText = {
  label: string;
  text: (name: string) => string;
  button: string;
  /** Can't be taken back. */
  isRisky?: boolean;
};

const ACTIONS: Record<ActionName, ActionText> = {
  "free-hint": {
    label: "Give a free hint",
    text: (name: string): string =>
      `${name} can then ask for one hint more, for an item they choose.`,
    button: "Give",
  },
  hint: {
    label: "Tell where an item is…",
    text: (name: string): string =>
      `Shows everyone where an item of ${name} is. It costs them nothing.`,
    button: "Tell",
  },
  item: {
    label: "Give an item…",
    text: (name: string): string =>
      `${name} gets it right away, on top of the one in the game.`,
    button: "Give",
    isRisky: true,
  },
  collect: {
    label: "Collect",
    text: (name: string): string =>
      `${name} gets all of their items that are left in other worlds. This can't be undone, except with a backup.`,
    button: "Collect",
    isRisky: true,
  },
  release: {
    label: "Release",
    text: (name: string): string =>
      `Everyone gets the items that are left in the world of ${name}. This can't be undone, except with a backup.`,
    button: "Release",
    isRisky: true,
  },
};
const ACTION_ENTRIES = Object.entries(ACTIONS) as [ActionName, ActionText][];
/** A release prints every item. */
const ANSWER_LINES_MAX = 20;

type ActionModalProps = {
  roomId: string;
  player: RoomPlayer;
  action: ActionName;
  onClose: () => void;
};

function ActionModal({
  roomId,
  player: { slot, name, game },
  action,
  onClose,
}: ActionModalProps): ReactElement {
  const { label, text, button, isRisky = false }: ActionText = ACTIONS[action];
  const needsItem: boolean = action === "item" || action === "hint";
  // Games that this website can't make aren't there. Then the name is typed.
  const { data: form } = useApi<GameForm>(
    needsItem ? `/games/form?name=${encodeURIComponent(game)}` : null,
  );
  const [item, setItem] = useState<string>("");
  const more: MoreOptions = useMoreOptions(item);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string[] | null>(null);

  async function send(): Promise<void> {
    setSending(true);
    setError(null);
    const body: PlayerAction =
      action === "item" || action === "hint" ? { action, item } : { action };
    try {
      const response = (await callApi(
        "POST",
        `/rooms/${roomId}/players/${String(slot)}/action`,
        { body },
      )) as PlayerActionResponse;
      setAnswer(response.answer);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title={`${label.replace("…", "")}: ${name}`}
    >
      <Stack>
        <Text size="sm">{text(name)}</Text>
        {needsItem && (
          <Autocomplete
            label="Item"
            data={[...new Set<string>(form?.items)]}
            limit={more.limit}
            scrollAreaProps={more.scrollAreaProps}
            onDropdownOpen={more.reset}
            onDropdownClose={more.reset}
            value={item}
            onChange={(value: string): void => {
              setItem(value);
              setAnswer(null);
            }}
            data-autofocus
          />
        )}
        {error !== null && <Alert color="red">{error}</Alert>}
        {answer !== null && (
          <Stack gap={4}>
            <Text size="sm">The server says:</Text>
            <Code
              block
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {answer.length === 0
                ? "Nothing. The console shows if there is more."
                : answer.slice(0, ANSWER_LINES_MAX).join("\n")}
              {answer.length > ANSWER_LINES_MAX && "\n…"}
            </Code>
          </Stack>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={sending}>
            {answer === null ? "Cancel" : "Close"}
          </Button>
          {(answer === null || needsItem) && (
            <Button
              {...(isRisky && { color: "red" })}
              loading={sending}
              disabled={(needsItem && item.trim() === "") || answer !== null}
              onClick={(): void => void send()}
            >
              {button}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}

/** What the admin can do for one player, without knowing the commands. */
export function PlayerActions({
  room,
  player,
}: {
  room: RoomDetails;
  player: RoomPlayer;
}): ReactElement {
  const [action, setAction] = useState<ActionName | null>(null);
  const isRunning: boolean = room.state === "running";
  return (
    <>
      <Menu position="bottom-end">
        <Menu.Target>
          <Button
            size="compact-sm"
            variant="default"
            aria-label={`Manage ${player.name}`}
            disabled={!isRunning}
            title={isRunning ? undefined : "Start the room first"}
          >
            Manage
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {ACTION_ENTRIES.map(
            ([name, { label, isRisky }]: [
              ActionName,
              ActionText,
            ]): ReactElement => (
              <Menu.Item
                key={name}
                {...(isRisky && { color: "red" })}
                onClick={(): void => setAction(name)}
              >
                {label}
              </Menu.Item>
            ),
          )}
        </Menu.Dropdown>
      </Menu>
      {action !== null && (
        <ActionModal
          roomId={room.id}
          player={player}
          action={action}
          onClose={(): void => setAction(null)}
        />
      )}
    </>
  );
}
