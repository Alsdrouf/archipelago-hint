"use client";

import type {
  Account,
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
import { useState, type ChangeEvent, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { EntryModal } from "@/components/rooms/entry-modal";
import { callApi, errorMessage } from "@/lib/api";

type RoomLobbyProps = {
  room: RoomDetails;
  lobby: Lobby;
  account: Account;
  onChange: () => void;
};

/** What everyone still has to do, or null when the game can be made. */
function describeWait(entries: LobbyEntry[]): string | null {
  if (entries.length === 0) return "Nobody has added a game yet.";
  const names: string[] = [
    ...new Set<string>(
      entries
        .filter(({ isReady }: LobbyEntry): boolean => !isReady)
        .map(({ account }: LobbyEntry): string => account.username),
    ),
  ];
  return names.length === 0 ? null : `Waiting for ${names.join(", ")}.`;
}

/** Where players add their settings, until the game is made of them. */
export function RoomLobby({
  room,
  lobby,
  account,
  onChange,
}: RoomLobbyProps): ReactElement {
  /** The one that is changed, or "new". */
  const [editing, setEditing] = useState<LobbyEntry | "new" | null>(null);
  const [removing, setRemoving] = useState<LobbyEntry | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/rooms/${room.id}`;
  const isManager: boolean = room.management !== null;
  const isGenerating: boolean = room.state === "generating";
  const own: LobbyEntry[] = lobby.entries.filter(
    (entry: LobbyEntry): boolean => entry.account.id === account.id,
  );
  const isReady: boolean =
    own.length > 0 && own.every((entry: LobbyEntry): boolean => entry.isReady);
  const wait: string | null = describeWait(lobby.entries);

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

  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between">
          <Title order={2} size="h4">
            Players
          </Title>
          {!isGenerating && own.length < lobby.gamesPerPlayer && (
            <Button size="compact-sm" onClick={(): void => setEditing("new")}>
              Add {own.length === 0 ? "your game" : "another game"}
            </Button>
          )}
        </Group>
        {lobby.gamesPerPlayer > 1 && (
          <Text size="sm" c="dimmed">
            Everyone can play up to {lobby.gamesPerPlayer} games.
          </Text>
        )}
        {lobby.entries.length === 0 ? (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            Nobody has added a game yet. Share the address of this page to
            invite people.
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
                {lobby.entries.map((entry: LobbyEntry): ReactElement => {
                  const isOwn: boolean = entry.account.id === account.id;
                  return (
                    <Table.Tr key={entry.id}>
                      <Table.Td>
                        <Text size="sm" {...(isOwn && { fw: 700 })}>
                          {entry.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {isOwn ? "You" : entry.account.username}
                        </Text>
                      </Table.Td>
                      <Table.Td>{entry.game}</Table.Td>
                      <Table.Td>
                        <Badge
                          variant="light"
                          color={entry.isReady ? "green" : "gray"}
                        >
                          {entry.isReady ? "Ready" : "Not yet"}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        {!isGenerating && (
                          <Group gap="xs" justify="flex-end" wrap="nowrap">
                            {isOwn && (
                              <Button
                                size="compact-sm"
                                variant="default"
                                aria-label={`Change the settings of ${entry.name}`}
                                onClick={(): void => setEditing(entry)}
                              >
                                Change
                              </Button>
                            )}
                            {(isOwn || isManager) && (
                              <Button
                                size="compact-sm"
                                variant="subtle"
                                color="gray"
                                aria-label={`Remove ${entry.name}`}
                                onClick={(): void => setRemoving(entry)}
                              >
                                Remove
                              </Button>
                            )}
                          </Group>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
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
            {isManager && (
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
          <Group justify="space-between">
            {own.length > 0 ? (
              <Switch
                label="I'm ready"
                checked={isReady}
                disabled={sending}
                onChange={(event: ChangeEvent<HTMLInputElement>): void => {
                  const isNowReady: boolean = event.currentTarget.checked;
                  void run((): Promise<unknown> =>
                    callApi("PUT", `${path}/ready`, {
                      body: { isReady: isNowReady },
                    }),
                  );
                }}
              />
            ) : (
              <span />
            )}
            <Group gap="sm">
              {wait !== null && lobby.entries.length > 0 && (
                <Text size="sm" c="dimmed">
                  {wait}
                </Text>
              )}
              {isManager ? (
                <Button
                  disabled={wait !== null}
                  loading={sending}
                  onClick={(): void =>
                    void run((): Promise<unknown> =>
                      callApi("POST", `${path}/generation`),
                    )
                  }
                >
                  Make the game
                </Button>
              ) : (
                wait === null && (
                  <Text size="sm" c="dimmed">
                    Everyone is ready. The host can make the game now.
                  </Text>
                )
              )}
            </Group>
          </Group>
        )}
      </Stack>
      {editing !== null && (
        <EntryModal
          roomId={room.id}
          entry={editing === "new" ? null : editing}
          username={account.username}
          onClose={(): void => setEditing(null)}
          onDone={onChange}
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
