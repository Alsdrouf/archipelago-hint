"use client";

import type { RoomSummary } from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Modal,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { ClickableRow } from "@/components/clickable-row";
import { ConfirmModal } from "@/components/confirm-modal";
import { RoomSummaryView } from "@/components/rooms/room-summary-view";
import { callApi } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { useApi, type ApiData } from "@/lib/use-api";

type Asked = { action: "open" | "delete"; room: RoomSummary };

/** The rooms that the admin kept, to go back to. Nothing when there are none. */
export function KeptRooms({
  currentName,
  onChange,
}: {
  /** The room that can be played now. */
  currentName: string | null;
  onChange: () => void;
}): ReactElement | null {
  const { data, error, reload }: ApiData<RoomSummary[]> =
    useApi<RoomSummary[]>("/rooms");
  const [asked, setAsked] = useState<Asked | null>(null);
  /** Whose details are open. */
  const [shown, setShown] = useState<RoomSummary | null>(null);
  const rooms: RoomSummary[] = (data ?? []).filter(
    ({ isCurrent }: RoomSummary): boolean => !isCurrent,
  );
  if (rooms.length === 0 && error === null) return null;
  return (
    <Paper withBorder p="lg">
      <Stack>
        <Title order={2} size="h4">
          Kept games
        </Title>
        {rooms.length > 0 && (
          <Text size="sm" c="dimmed">
            Click a game to see its players, their progress and files.
          </Text>
        )}
        {error !== null && <Alert color="red">{error}</Alert>}
        {rooms.length > 0 && (
          <Table.ScrollContainer minWidth={480}>
            <Table highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Game</Table.Th>
                  <Table.Th>Players</Table.Th>
                  <Table.Th>Last active</Table.Th>
                  <Table.Th aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rooms.map((room: RoomSummary): ReactElement => (
                  <ClickableRow
                    key={room.id}
                    onOpen={(): void => setShown(room)}
                  >
                    <Table.Td style={{ overflowWrap: "anywhere" }}>
                      {room.name}
                      {room.state === "lobby" && (
                        <Text size="xs" c="dimmed">
                          Still a lobby
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>{room.players.length}</Table.Td>
                    <Table.Td>{formatTime(room.lastActiveAt)}</Table.Td>
                    <Table.Td>
                      <Group gap="xs" justify="flex-end" wrap="nowrap">
                        <Button
                          size="compact-sm"
                          variant="default"
                          aria-label={`Open ${room.name} again`}
                          onClick={(): void =>
                            setAsked({ action: "open", room })
                          }
                        >
                          Open again
                        </Button>
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color="gray"
                          aria-label={`Delete ${room.name}`}
                          onClick={(): void =>
                            setAsked({ action: "delete", room })
                          }
                        >
                          Delete
                        </Button>
                      </Group>
                    </Table.Td>
                  </ClickableRow>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Stack>
      {shown !== null && (
        <Modal
          opened
          size="xl"
          title={shown.name}
          onClose={(): void => setShown(null)}
        >
          <RoomSummaryView room={shown} />
        </Modal>
      )}
      {asked !== null && (
        <ConfirmModal
          confirmation={
            asked.action === "open"
              ? {
                  title: `Open ${asked.room.name} again?`,
                  text:
                    currentName === null
                      ? "It goes on where it was."
                      : `It goes on where it was. ${currentName} stops, and is kept here instead.`,
                  button: "Open",
                  isRisky: false,
                }
              : {
                  title: `Delete ${asked.room.name}?`,
                  text: "This can't be undone. The game, its progress and all backups are deleted.",
                  button: "Delete",
                  isRisky: true,
                }
          }
          onConfirm={async (): Promise<void> => {
            const path = `/rooms/${asked.room.id}`;
            await (asked.action === "open"
              ? callApi("POST", `${path}/open`)
              : callApi("DELETE", path));
            reload();
            onChange();
          }}
          onClose={(): void => setAsked(null)}
        />
      )}
    </Paper>
  );
}
