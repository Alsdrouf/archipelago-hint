"use client";

import type { CurrentRoomResponse, RoomDetails } from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import dynamic from "next/dynamic";
import type { ReactElement, ReactNode } from "react";

import { CopyText } from "@/components/copy-text";
import { NoLoader } from "@/components/part-loader";
import { KeptRooms } from "@/components/rooms/kept-rooms";
import { RoomControls } from "@/components/rooms/room-controls";
import { RoomLobby } from "@/components/rooms/room-lobby";
import { RoomPlayers } from "@/components/rooms/room-players";
import { RoomStateBadge } from "@/components/rooms/room-state-badge";
import { useSite } from "@/lib/site-store";
import { useApi, type ApiData } from "@/lib/use-api";

const CreateRoomModal = dynamic(
  () =>
    import("@/components/rooms/create-room-modal").then(
      ({ CreateRoomModal }) => CreateRoomModal,
    ),
  { loading: NoLoader },
);

const LockedRoom = dynamic(
  () =>
    import("@/components/rooms/locked-room").then(
      ({ LockedRoom }) => LockedRoom,
    ),
  { loading: NoLoader },
);

const REFRESH_MS = 3000;

function Labeled({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Stack gap={4}>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      {children}
    </Stack>
  );
}

/** What players need to join the game. */
function Game({ room }: { room: RoomDetails }): ReactElement | null {
  const { room: address } = useSite();
  if (address === null) return null;
  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group gap="xl" align="flex-start">
          <Labeled label="Address for your game">
            <CopyText value={`${address.domain}:${String(address.port)}`} />
          </Labeled>
          {room.hasPassword && (
            <Labeled label="Password">
              {room.management === null ? (
                <Text>The one that you entered here</Text>
              ) : (
                <>
                  <CopyText value={room.management.settings.password} />
                  <Text size="xs" c="dimmed">
                    Only you see it here. Send it to your players.
                  </Text>
                </>
              )}
            </Labeled>
          )}
          <Labeled label="Archipelago version">
            <Text>{room.version}</Text>
          </Labeled>
        </Group>
        <RoomPlayers room={room} address={address} />
      </Stack>
    </Paper>
  );
}

function CurrentRoom(): ReactElement {
  const { isAdmin } = useSite();
  const { data, error, reload }: ApiData<CurrentRoomResponse> =
    useApi<CurrentRoomResponse>("/rooms/current", REFRESH_MS);
  const [creating, create] = useDisclosure(false);
  const room: RoomDetails | null = data?.room ?? null;
  return (
    <Stack>
      {error !== null && (
        <Alert color="red" title="Couldn't load the room">
          {error}
        </Alert>
      )}
      {data === null && error === null && (
        <Loader size="sm" aria-label="Loading the room" />
      )}
      {data !== null && (
        <Paper withBorder px="lg" py="md">
          <Group justify="space-between">
            <Group>
              <Title order={1} size="h2" style={{ overflowWrap: "anywhere" }}>
                {room?.name ?? "Room"}
              </Title>
              {room !== null && <RoomStateBadge state={room.state} />}
            </Group>
            {isAdmin && (
              <Button size="sm" onClick={create.open}>
                Start a new game
              </Button>
            )}
          </Group>
        </Paper>
      )}
      {data?.isLocked === true && <LockedRoom onUnlock={reload} />}
      {data !== null && room === null && !data.isLocked && (
        <Paper withBorder p="lg">
          <Text size="sm" c="dimmed" py="xl" ta="center">
            There is no game right now.
            {!isAdmin && " Come back when the admin has started one."}
          </Text>
        </Paper>
      )}
      {room !== null &&
        (room.lobby === null ? (
          <Game room={room} />
        ) : (
          <RoomLobby
            // What is open in one lobby has no use in another.
            key={`lobby-${room.id}`}
            room={room}
            lobby={room.lobby}
            onChange={reload}
          />
        ))}
      {room !== null && room.management !== null && (
        <RoomControls
          // Other parts, once there is a game.
          key={`controls-${room.id}-${room.lobby === null ? "game" : "lobby"}`}
          room={room}
          management={room.management}
          onChange={reload}
        />
      )}
      {isAdmin && data !== null && (
        <KeptRooms
          // Another current room changes which ones are kept.
          key={`kept-${room?.id ?? ""}`}
          currentName={room?.name ?? null}
          onChange={reload}
        />
      )}
      {creating && (
        <CreateRoomModal
          current={room}
          onClose={create.close}
          onDone={reload}
        />
      )}
    </Stack>
  );
}

/** The one room that this website hosts, for its players and the admin. */
export function RoomPanel(): ReactElement {
  const { isAdmin } = useSite();
  // Loaded again after signing in or out, as the admin sees more.
  return <CurrentRoom key={String(isAdmin)} />;
}
