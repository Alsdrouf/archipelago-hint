"use client";

import type { Account, RoomDetails } from "@api/contract";
import {
  Alert,
  Anchor,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactElement, ReactNode } from "react";

import { AccountGate } from "@/components/account-gate";
import { CopyText } from "@/components/copy-text";
import { RoomControls } from "@/components/rooms/room-controls";
import { RoomLobby } from "@/components/rooms/room-lobby";
import { RoomPlayers } from "@/components/rooms/room-players";
import { RoomStateBadge } from "@/components/rooms/room-state-badge";
import { useAccount } from "@/lib/account-store";
import { useApi, type ApiData } from "@/lib/use-api";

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

function Room({ id, account }: { id: string; account: Account }): ReactElement {
  const {
    data: room,
    error,
    reload,
  }: ApiData<RoomDetails> = useApi<RoomDetails>(
    `/rooms/${encodeURIComponent(id)}`,
    REFRESH_MS,
  );
  const domain: string = useAccount().rooms?.domain ?? "";
  return (
    <Stack>
      {error !== null && (
        <Alert color="red" title="Couldn't load this room">
          {error}
        </Alert>
      )}
      {room === null ? (
        error === null && <Loader size="sm" aria-label="Loading the room" />
      ) : (
        <>
          <Group>
            <Title order={1} size="h2" style={{ overflowWrap: "anywhere" }}>
              {room.name}
            </Title>
            <RoomStateBadge state={room.state} />
          </Group>
          {room.lobby !== null ? (
            <RoomLobby
              room={room}
              lobby={room.lobby}
              account={account}
              onChange={reload}
            />
          ) : (
            <Paper withBorder p="lg">
              <Stack>
                <Group gap="xl" align="flex-start">
                  <Labeled label="Address for your game">
                    <CopyText value={`${domain}:${String(room.port)}`} />
                  </Labeled>
                  {room.password !== "" && (
                    <Labeled label="Password">
                      <CopyText value={room.password} />
                    </Labeled>
                  )}
                  <Labeled label="Archipelago version">
                    <Text>{room.version}</Text>
                  </Labeled>
                </Group>
                <RoomPlayers
                  room={room}
                  account={account}
                  domain={domain}
                  onChange={reload}
                />
              </Stack>
            </Paper>
          )}
          {room.management !== null && (
            <RoomControls
              // Other parts, once there is a game.
              key={room.lobby === null ? "game" : "lobby"}
              room={room}
              management={room.management}
              onChange={reload}
            />
          )}
        </>
      )}
    </Stack>
  );
}

/** One room, for its players and the people who manage it. */
export function RoomPanel(): ReactElement {
  const { id } = useParams<{ id: string }>();
  return (
    <Stack>
      <Anchor component={Link} href="/rooms" size="sm">
        Rooms
      </Anchor>
      <AccountGate>
        {(account: Account): ReactElement => <Room id={id} account={account} />}
      </AccountGate>
    </Stack>
  );
}
