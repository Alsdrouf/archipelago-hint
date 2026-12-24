"use client";

import type { RoomAddress, RoomDetails, RoomPlayer } from "@api/contract";
import { Anchor, Button, Group, Table, Text } from "@mantine/core";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState, type ReactElement } from "react";

import { SlotPasswordLink } from "@/components/rooms/slot-password-link";
import { NoLoader } from "@/components/part-loader";
import { PlayerGoalText } from "@/components/player-goal-text";
import { PlayerActions } from "@/components/rooms/player-actions";
import { RoomFiles } from "@/components/rooms/room-files";
import { DEFAULT_TAB } from "@/lib/room-paths";
import { playerColor } from "@/lib/player-colors";
import { useRoomPassword } from "@/lib/room-password";
import { openRoom } from "@/lib/saved-connection";
import { closeSession } from "@/lib/session-store";

const PlayerSettings = dynamic(
  () =>
    import("@/components/rooms/player-settings").then(
      ({ PlayerSettings }) => PlayerSettings,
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
const EnterPasswordModal = dynamic(
  () =>
    import("@/components/rooms/slot-password").then(
      ({ EnterPasswordModal }) => EnterPasswordModal,
    ),
  { loading: NoLoader },
);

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
  /** Whose settings are open. */
  const [shown, setShown] = useState<RoomPlayer | null>(null);
  /** Whose password is being changed. */
  const [changing, setChanging] = useState<RoomPlayer | null>(null);
  /** Whose password is needed to go on. */
  const [locked, setLocked] = useState<RoomPlayer | null>(null);
  const { password: entered } = useRoomPassword();
  /** Empty when there is none. Null when this visitor has to enter it. */
  const roomPassword: string | null = room.hasPassword
    ? (room.management?.settings.password ?? entered)
    : "";
  function open({ name }: RoomPlayer, password: string): void {
    // One connection at a time, and this can be another player.
    closeSession();
    openRoom({
      host: domain,
      port: String(port),
      slot: name,
      password,
    });
    router.push(`/${DEFAULT_TAB}`);
  }

  const hasGoals: boolean = room.players.some(
    ({ goal }: RoomPlayer): boolean => goal !== null,
  );

  return (
    <>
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
                    <Text
                      size="sm"
                      fw={isOwn ? 700 : 500}
                      c={playerColor(player)}
                    >
                      {player.name}
                    </Text>
                    {isOwn && (
                      <Text size="xs" c="dimmed">
                        You
                      </Text>
                    )}
                    <SlotPasswordLink
                      room={room}
                      player={player}
                      onChange={(): void => setChanging(player)}
                    />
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
                    {player.settingsId !== null && (
                      <Anchor
                        component="button"
                        type="button"
                        size="sm"
                        aria-label={`Settings of ${player.name}`}
                        onClick={(): void => setShown(player)}
                      >
                        Settings (YAML)
                      </Anchor>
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
                        onClick={(): void =>
                          player.hasPassword || roomPassword === null
                            ? setLocked(player)
                            : open(player, roomPassword)
                        }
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
      {changing !== null && (
        <SlotPasswordModal
          path={`/rooms/${room.id}/players/${String(changing.slot)}`}
          player={changing}
          isAdmin={room.management !== null}
          onClose={(): void => setChanging(null)}
        />
      )}
      {locked !== null && (
        <EnterPasswordModal
          name={locked.name}
          text={
            locked.hasPassword
              ? `${locked.name} has a password of their own.`
              : "Enter the password of the room again."
          }
          onEnter={(password: string): void => open(locked, password)}
          onClose={(): void => setLocked(null)}
        />
      )}
      {shown !== null && (
        <PlayerSettings
          roomId={room.id}
          player={shown}
          onClose={(): void => setShown(null)}
        />
      )}
    </>
  );
}
