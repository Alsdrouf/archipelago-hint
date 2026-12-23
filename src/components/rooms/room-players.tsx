"use client";

import type { RoomAddress, RoomDetails, RoomPlayer } from "@api/contract";
import { Button, Group, Table, Text } from "@mantine/core";
import { useRouter } from "next/navigation";
import type { ReactElement } from "react";

import { PlayerGoalText } from "@/components/player-goal-text";
import { PlayerActions } from "@/components/rooms/player-actions";
import { RoomFiles } from "@/components/rooms/room-files";
import { DEFAULT_TAB } from "@/lib/room-paths";
import { openRoom } from "@/lib/saved-connection";

type RoomPlayersProps = {
  room: RoomDetails;
  address: RoomAddress;
};

/** Who plays what, with their files. */
export function RoomPlayers({
  room,
  address: { domain, port },
}: RoomPlayersProps): ReactElement {
  const router = useRouter();
  function open({ name }: RoomPlayer): void {
    openRoom({
      host: domain,
      port: String(port),
      slot: name,
      password: room.password,
    });
    router.push(`/${DEFAULT_TAB}`);
  }

  const hasGoals: boolean = room.players.some(
    ({ goal }: RoomPlayer): boolean => goal !== null,
  );

  return (
    <Table.ScrollContainer minWidth={640}>
      <Table verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Player</Table.Th>
            <Table.Th>Game</Table.Th>
            {hasGoals && <Table.Th>Goal</Table.Th>}
            <Table.Th>Files</Table.Th>
            <Table.Th aria-label="Actions" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {room.players.map((player: RoomPlayer): ReactElement => {
            const { isOwn } = player;
            return (
              <Table.Tr key={player.slot}>
                <Table.Td>
                  <Text size="sm" {...(isOwn && { fw: 700 })}>
                    {player.name}
                  </Text>
                  {isOwn && (
                    <Text size="xs" c="dimmed">
                      You
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>{player.game}</Table.Td>
                {hasGoals && (
                  <Table.Td>
                    <PlayerGoalText goal={player.goal} />
                  </Table.Td>
                )}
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
                    {room.management !== null && (
                      <PlayerActions room={room} player={player} />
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
  );
}
