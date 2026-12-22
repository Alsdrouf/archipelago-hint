"use client";

import type { Account, RoomDetails, RoomPlayer } from "@api/contract";
import { Alert, Button, Group, Stack, Table, Text } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useState, type ReactElement } from "react";

import { RoomFiles } from "@/components/rooms/room-files";
import { callApi, errorMessage } from "@/lib/api";
import { openRoom } from "@/lib/saved-connection";

type RoomPlayersProps = {
  room: RoomDetails;
  account: Account;
  domain: string;
  onChange: () => void;
};

/** Who plays what, with their files. */
export function RoomPlayers({
  room,
  account,
  domain,
  onChange,
}: RoomPlayersProps): ReactElement {
  const router = useRouter();
  /** The slot that is being taken or left. */
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setOwn(slot: number, isOwn: boolean): Promise<void> {
    setSending(slot);
    setError(null);
    try {
      await callApi(
        isOwn ? "PUT" : "DELETE",
        `/rooms/${room.id}/players/${String(slot)}`,
      );
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(null);
      onChange();
    }
  }

  function open({ name }: RoomPlayer): void {
    openRoom({
      host: domain,
      port: String(room.port),
      slot: name,
      password: room.password,
    });
    router.push("/hints");
  }

  return (
    <Stack>
      {error !== null && <Alert color="red">{error}</Alert>}
      <Table.ScrollContainer minWidth={640}>
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Player</Table.Th>
              <Table.Th>Game</Table.Th>
              <Table.Th>Files</Table.Th>
              <Table.Th aria-label="Actions" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {room.players.map((player: RoomPlayer): ReactElement => {
              const isOwn: boolean = player.account?.id === account.id;
              const canFree: boolean =
                player.account !== null && (isOwn || room.management !== null);
              return (
                <Table.Tr key={player.slot}>
                  <Table.Td>
                    <Text size="sm" {...(isOwn && { fw: 700 })}>
                      {player.name}
                    </Text>
                    {player.account !== null && (
                      <Text size="xs" c="dimmed">
                        {isOwn ? "You" : player.account.username}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>{player.game}</Table.Td>
                  <Table.Td>
                    {player.files.length > 0 ? (
                      <RoomFiles roomId={room.id} files={player.files} />
                    ) : (
                      <Text size="sm" c="dimmed">
                        Needs no file
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs" justify="flex-end" wrap="nowrap">
                      {player.account === null && (
                        <Button
                          size="compact-sm"
                          variant="default"
                          loading={sending === player.slot}
                          onClick={(): void => void setOwn(player.slot, true)}
                        >
                          This is me
                        </Button>
                      )}
                      {canFree && (
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color="gray"
                          loading={sending === player.slot}
                          onClick={(): void => void setOwn(player.slot, false)}
                        >
                          {isOwn ? "Not me" : "Free up"}
                        </Button>
                      )}
                      <Button
                        size="compact-sm"
                        variant={isOwn ? "filled" : "default"}
                        aria-label={`Open the hints of ${player.name}`}
                        disabled={room.state === "stopped"}
                        onClick={(): void => open(player)}
                      >
                        Open hints
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}
