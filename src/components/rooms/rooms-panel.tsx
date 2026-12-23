"use client";

import type { Account, RoomSummary, RoomView } from "@api/contract";
import {
  Alert,
  Anchor,
  Button,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import Link from "next/link";
import { useState, type ReactElement } from "react";

import { AccountGate } from "@/components/account-gate";
import { Breadcrumb } from "@/components/breadcrumb";
import { CreateRoomModal } from "@/components/rooms/create-room-modal";
import { RoomStateBadge } from "@/components/rooms/room-state-badge";
import { formatBytes, formatTime } from "@/lib/format";
import { useApi, type ApiData } from "@/lib/use-api";

const REFRESH_MS = 10_000;

const NOTHING: Record<RoomView, string> = {
  mine: "No rooms yet. Open the link of a room and choose who you are, and it appears here.",
  public: "Nobody listed a room for everyone.",
  all: "There are no rooms on this website.",
};

function RoomsTable({ view }: { view: RoomView }): ReactElement {
  const { data: rooms, error }: ApiData<RoomSummary[]> = useApi<RoomSummary[]>(
    `/rooms?view=${view}`,
    REFRESH_MS,
  );
  const isAll: boolean = view === "all";
  return (
    <Stack>
      {error !== null && (
        <Alert color="red" title="Couldn't load the rooms">
          {error}
        </Alert>
      )}
      {rooms === null && error === null && (
        <Loader size="sm" aria-label="Loading rooms" />
      )}
      {rooms?.length === 0 && (
        <Text size="sm" c="dimmed" py="xl" ta="center">
          {NOTHING[view]}
        </Text>
      )}
      {rooms !== null && rooms.length > 0 && (
        <Table.ScrollContainer minWidth={600}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Room</Table.Th>
                <Table.Th>State</Table.Th>
                <Table.Th>Players</Table.Th>
                <Table.Th>Host</Table.Th>
                <Table.Th>Last active</Table.Th>
                {isAll && <Table.Th>Port</Table.Th>}
                {isAll && <Table.Th>Memory</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rooms.map((room: RoomSummary): ReactElement => (
                <Table.Tr key={room.id}>
                  <Table.Td>
                    <Anchor component={Link} href={`/rooms/${room.id}`}>
                      {room.name}
                    </Anchor>
                    {room.ownSlots.length > 0 && (
                      <Text size="xs" c="dimmed">
                        You play {room.ownSlots.join(", ")}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <RoomStateBadge state={room.state} />
                  </Table.Td>
                  <Table.Td>{room.playerCount}</Table.Td>
                  <Table.Td>{room.owner ?? "Deleted account"}</Table.Td>
                  <Table.Td>{formatTime(room.lastActiveAt)}</Table.Td>
                  {isAll && <Table.Td>{room.port}</Table.Td>}
                  {isAll && (
                    <Table.Td>
                      {room.memoryBytes === null
                        ? "–"
                        : formatBytes(room.memoryBytes)}
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
    </Stack>
  );
}

function Rooms({ role }: { role: Account["role"] }): ReactElement {
  const [view, setView] = useState<RoomView>("mine");
  const [creating, create] = useDisclosure(false);
  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between">
          <SegmentedControl<RoomView>
            size="sm"
            aria-label="Which rooms to show"
            value={view}
            onChange={setView}
            data={[
              { value: "mine", label: "My rooms" },
              { value: "public", label: "Open to everyone" },
              ...(role === "admin"
                ? [{ value: "all" as const, label: "All" }]
                : []),
            ]}
          />
          {role !== "user" && (
            <Button size="sm" onClick={create.open}>
              Host a game
            </Button>
          )}
        </Group>
        <RoomsTable key={view} view={view} />
      </Stack>
      {creating && <CreateRoomModal onClose={create.close} />}
    </Paper>
  );
}

/** The rooms that this website hosts. */
export function RoomsPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Rooms" />
      <Title order={1} size="h2">
        Rooms
      </Title>
      <AccountGate>
        {({ role }: Account): ReactElement => <Rooms role={role} />}
      </AccountGate>
    </Stack>
  );
}
