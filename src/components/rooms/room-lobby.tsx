"use client";

import type {
  LobbyEntry,
  RoomDetails,
  RoomLobby as Lobby,
} from "@api/contract";
import {
  Alert,
  Badge,
  Button,
  Code,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Spoiler,
  Stack,
  Switch,
  Table,
  Text,
  Title,
} from "@mantine/core";
import dynamic from "next/dynamic";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { PageDrop } from "@/components/file-drop";
import { NoLoader } from "@/components/part-loader";
import { PlayerFiles } from "@/components/player-files";
import { SlotPasswordLink } from "@/components/rooms/slot-password-link";
import { callApi, errorMessage } from "@/lib/api";
import { playerColor } from "@/lib/player-colors";
import { saveUnsaved } from "@/lib/unsaved";
import { readYamlFile } from "@/lib/yaml-file";

const EntryModal = dynamic(
  () =>
    import("@/components/rooms/entry-modal").then(
      ({ EntryModal }) => EntryModal,
    ),
  { loading: NoLoader },
);

const SlotPasswordModal = dynamic(
  () =>
    import("@/components/rooms/slot-password").then(
      ({ SlotPasswordModal }) => SlotPasswordModal,
    ),
  { loading: NoLoader },
);

type RoomLobbyProps = {
  room: RoomDetails;
  lobby: Lobby;
  onChange: () => void;
};

const joinNames = (entries: LobbyEntry[]): string =>
  entries.map(({ name }: LobbyEntry): string => name).join(", ");

/** Where players add their settings, until the game is made of them. */
export function RoomLobby({
  room,
  lobby,
  onChange,
}: RoomLobbyProps): ReactElement {
  /** The one that is changed, or "new". */
  const [editing, setEditing] = useState<LobbyEntry | "new" | null>(null);
  /** What to fill in, from a file that was dropped. */
  const [droppedYaml, setDroppedYaml] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LobbyEntry | null>(null);
  /** Whose password is being changed. */
  const [locking, setLocking] = useState<LobbyEntry | null>(null);
  /** Whether to ask about making the game before everyone is ready. */
  const [asking, setAsking] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/rooms/${room.id}`;
  const isAdmin: boolean = room.management !== null;
  const isGenerating: boolean = room.state === "generating";
  const own: LobbyEntry[] = lobby.entries.filter(
    ({ isOwn }: LobbyEntry): boolean => isOwn,
  );
  const canAdd: boolean = isAdmin || own.length < lobby.gamesPerPlayer;
  const isEmpty: boolean = lobby.entries.length === 0;
  const notReady: LobbyEntry[] = lobby.entries.filter(
    ({ isReady }: LobbyEntry): boolean => !isReady,
  );

  function edit(entry: LobbyEntry | "new"): void {
    setDroppedYaml(null);
    setEditing(entry);
  }

  /** Opens the window with these settings. Nothing is saved before that is done there. */
  async function drop(files: File[]): Promise<void> {
    // Without room for another game, it can only be for the one that is there.
    const target: LobbyEntry | "new" | undefined = canAdd
      ? "new"
      : own.length === 1
        ? own[0]
        : undefined;
    if (!target) {
      setError(
        'You have added all your games. Choose "Change" next to one, and drop the file there.',
      );
      return;
    }
    try {
      setDroppedYaml(await readYamlFile(files));
      setEditing(target);
      setError(null);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    }
  }

  async function run(action: () => Promise<unknown>): Promise<void> {
    setSending(true);
    setError(null);
    try {
      await action();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
      onChange();
    }
  }

  function setReady({ id }: LobbyEntry, isReady: boolean): void {
    void run((): Promise<unknown> =>
      callApi("PUT", `${path}/entries/${String(id)}/ready`, {
        body: { isReady },
      }),
    );
  }

  async function generate(): Promise<void> {
    // What the admin changed under it without pressing "Save".
    await saveUnsaved();
    await callApi("POST", `${path}/generation`, {
      // Only those that the admin was told about.
      body: { notReady: notReady.map(({ id }: LobbyEntry): number => id) },
    });
  }

  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between">
          <Title order={2} size="h4">
            Players
          </Title>
          {!isGenerating && canAdd && (
            <Button size="compact-sm" onClick={(): void => edit("new")}>
              Add {own.length === 0 ? "your game" : "another game"}
            </Button>
          )}
        </Group>
        {lobby.gamesPerPlayer > 1 && (
          <Text size="sm" c="dimmed">
            Everyone can play up to {lobby.gamesPerPlayer} games.
            {isAdmin && " You can add as many as you want."}
          </Text>
        )}
        {lobby.entries.length === 0 ? (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            Nobody has added a game yet. Add yours, or drop a YAML file here.
            Share the address of this page to invite people.
          </Text>
        ) : (
          <Table.ScrollContainer minWidth={560}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Player</Table.Th>
                  <Table.Th>Game</Table.Th>
                  <Table.Th>Ready</Table.Th>
                  <Table.Th aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {lobby.entries.map(
                  (entry: LobbyEntry, index: number): ReactElement => {
                    const { isOwn, isReady } = entry;
                    const canChange: boolean =
                      !isGenerating && (isOwn || isAdmin);
                    return (
                      <Table.Tr key={entry.id}>
                        <Table.Td>
                          <Text
                            // Not a paragraph, as the pop-up is in it.
                            component="div"
                            size="sm"
                            fw={isOwn ? 700 : 500}
                          >
                            <PlayerFiles
                              roomId={room.id}
                              slot={index + 1}
                              name={entry.name}
                              game={entry.game}
                              entryId={entry.id}
                            >
                              {/* The slots of the game are in this order. */}
                              <Text
                                span
                                inherit
                                c={playerColor({ slot: index + 1 })}
                              >
                                {entry.name}
                              </Text>
                            </PlayerFiles>
                          </Text>
                          {isOwn && (
                            <Text size="xs" c="dimmed">
                              You
                            </Text>
                          )}
                          <SlotPasswordLink
                            room={room}
                            player={entry}
                            isLocked={isGenerating}
                            onChange={(): void => setLocking(entry)}
                          />
                        </Table.Td>
                        <Table.Td>{entry.game}</Table.Td>
                        <Table.Td>
                          {canChange ? (
                            <Switch
                              aria-label={`${entry.name} is ready`}
                              label={isReady ? "Ready" : "Not yet"}
                              checked={isReady}
                              disabled={sending}
                              onChange={(
                                event: ChangeEvent<HTMLInputElement>,
                              ): void =>
                                setReady(entry, event.currentTarget.checked)
                              }
                            />
                          ) : (
                            <Badge
                              variant="light"
                              color={isReady ? "green" : "gray"}
                            >
                              {isReady ? "Ready" : "Not yet"}
                            </Badge>
                          )}
                        </Table.Td>
                        <Table.Td>
                          {canChange && (
                            <Group gap="xs" justify="flex-end" wrap="nowrap">
                              <Button
                                size="compact-sm"
                                variant="default"
                                aria-label={`Change the settings of ${entry.name}`}
                                onClick={(): void => edit(entry)}
                              >
                                Change
                              </Button>
                              <Button
                                size="compact-sm"
                                variant="subtle"
                                color="gray"
                                aria-label={`Remove ${entry.name}`}
                                onClick={(): void => setRemoving(entry)}
                              >
                                Remove
                              </Button>
                            </Group>
                          )}
                        </Table.Td>
                      </Table.Tr>
                    );
                  },
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
        {own.length > 0 && !isGenerating && (
          <Text size="sm" c="dimmed">
            Turn the switch on once your settings are final. This browser
            remembers what is yours, so only you and the admin can change it.
          </Text>
        )}
        {error !== null && <Alert color="red">{error}</Alert>}
        {!isGenerating && lobby.problem !== null && (
          <Alert
            color="red"
            title="The game couldn't be made"
            // Otherwise the log makes it wider than the page.
            styles={{ body: { minWidth: 0 } }}
          >
            <Stack gap="xs">
              <Text
                size="sm"
                style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              >
                {lobby.problem}
              </Text>
              {lobby.log !== null && lobby.log !== "" && (
                <Spoiler
                  maxHeight={0}
                  showLabel="Show what Archipelago printed"
                  hideLabel="Hide it"
                >
                  <ScrollArea.Autosize mah={320}>
                    <Code block>{lobby.log}</Code>
                  </ScrollArea.Autosize>
                </Spoiler>
              )}
            </Stack>
          </Alert>
        )}
        {isGenerating ? (
          <Group justify="space-between">
            <Group gap="sm">
              <Loader size="xs" />
              <Text size="sm">
                Making the game. Large ones can take some minutes.
              </Text>
            </Group>
            {isAdmin && (
              <Button
                size="compact-sm"
                variant="default"
                loading={sending}
                onClick={(): void =>
                  void run((): Promise<unknown> =>
                    callApi("DELETE", `${path}/generation`),
                  )
                }
              >
                Stop
              </Button>
            )}
          </Group>
        ) : (
          <Group justify="flex-end">
            {notReady.length > 0 && (
              <Text size="sm" c="dimmed">
                Waiting for {joinNames(notReady)}.
              </Text>
            )}
            {isAdmin ? (
              <Button
                disabled={isEmpty}
                loading={sending}
                onClick={(): void => {
                  if (notReady.length > 0) setAsking(true);
                  else void run(generate);
                }}
              >
                Make the game
              </Button>
            ) : (
              !isEmpty &&
              notReady.length === 0 && (
                <Text size="sm" c="dimmed">
                  Everyone is ready. The admin can make the game now.
                </Text>
              )
            )}
          </Group>
        )}
      </Stack>
      <PageDrop
        text={
          canAdd
            ? "Drop the YAML file to add your game"
            : "Drop the YAML file to change your game"
        }
        isDisabled={
          isGenerating ||
          editing !== null ||
          locking !== null ||
          removing !== null ||
          asking
        }
        onFiles={(files: File[]): void => void drop(files)}
      />
      {editing !== null && (
        <EntryModal
          roomId={room.id}
          slotPasswords={room.slotPasswords}
          isAdmin={isAdmin}
          entry={editing === "new" ? null : editing}
          droppedYaml={droppedYaml}
          // The next ones of the admin are often for others.
          playerName={isAdmin ? "" : (own[0]?.name ?? "")}
          onClose={(): void => setEditing(null)}
          onDone={onChange}
        />
      )}
      {locking !== null && !isGenerating && (
        <SlotPasswordModal
          path={`${path}/entries/${String(locking.id)}`}
          player={locking}
          isAdmin={isAdmin}
          onClose={(): void => {
            setLocking(null);
            onChange();
          }}
        />
      )}
      {asking && !isGenerating && (
        <ConfirmModal
          confirmation={{
            title: "Make the game now?",
            text:
              notReady.length > 0
                ? `Not ready yet: ${joinNames(notReady)}. Their games are made with the settings they have saved so far, and those can't be changed afterwards.`
                : "Everyone is ready now.",
            button: notReady.length > 0 ? "Make it anyway" : "Make the game",
            isRisky: notReady.length > 0,
          }}
          onConfirm={async (): Promise<void> => {
            try {
              await generate();
            } finally {
              onChange();
            }
          }}
          onClose={(): void => setAsking(false)}
        />
      )}
      {removing !== null && (
        <ConfirmModal
          confirmation={{
            title: `Remove ${removing.name}?`,
            text: "Its settings are deleted from this room.",
            button: "Remove",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `${path}/entries/${String(removing.id)}`);
            onChange();
          }}
          onClose={(): void => setRemoving(null)}
        />
      )}
    </Paper>
  );
}
