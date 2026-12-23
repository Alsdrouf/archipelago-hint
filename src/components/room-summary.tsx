"use client";

import type { PlayerActivity, RoomActivity } from "@api/contract";
import {
  Badge,
  Button,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useInterval } from "@mantine/hooks";
import type { Client, Player } from "archipelago.js";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { ColoredPart } from "@/components/colored-part";
import { PlayerFiles } from "@/components/player-files";
import { PlayerGoalText } from "@/components/player-goal-text";
import { PlayerStatusBadge } from "@/components/player-status-badge";
import { getHintBudget, type HintBudget } from "@/lib/hint-budget";
import type { ClientStore } from "@/lib/client-store";
import { formatAgo, formatDuration } from "@/lib/format";
import { getPlayerGoalsStore, type PlayerGoals } from "@/lib/player-goals";
import {
  getPlayerProgressStore,
  toPercentage,
  type PlayerProgress,
  type PlayerProgressStore,
  type RoomProgress,
} from "@/lib/player-progress";
import {
  getPlayerStatusStore,
  type PlayerStatus,
  type PlayerStatuses,
  type PlayerStatusStore,
} from "@/lib/player-status";
import { useRoomActivity, useRoomId } from "@/lib/room-activity";
import { playerPart } from "@/lib/server-feed";

type RoomSummaryProps = {
  client: Client;
  server: string;
  onDisconnect: () => void;
};

function formatChecks(checks: number | null): string {
  if (checks === null) return "Not enough checks left";
  return checks === 1 ? "1 check" : `${String(checks)} checks`;
}

function describeChecks({ checked, total, exact }: PlayerProgress): string {
  return `${exact || checked === total ? "" : "At least "}${String(checked)} of ${String(total)} checks done`;
}

const MINUTE_MS: number = 60_000;

function describeActivity({
  lastCheckAt,
  playedSeconds,
}: PlayerActivity): string {
  return `${lastCheckAt === null ? "No check yet" : `Last check ${formatAgo(lastCheckAt)}`}. Played ${formatDuration(playedSeconds)}.`;
}

function LastCheck({ activity }: { activity: PlayerActivity }): ReactElement {
  // It gets older while nothing else happens.
  const [, update] = useState<number>(0);
  useInterval((): void => update(Date.now()), MINUTE_MS, { autoInvoke: true });
  return (
    <Text size="xs" c="dimmed" title={describeActivity(activity)}>
      {activity.lastCheckAt === null
        ? "No checks"
        : formatAgo(activity.lastCheckAt)}
    </Text>
  );
}

/** Longer player lists scroll. This fits about 15 players. */
const PLAYERS_HEIGHT: number = 560;

export function RoomSummary({
  client,
  server,
  onDisconnect,
}: RoomSummaryProps): ReactElement {
  // The client is mutable, so re-render when the room or a player's alias changes.
  const [, setRevision] = useState<number>(0);
  useEffect((): (() => void) => {
    const refresh = (): void =>
      setRevision((revision: number): number => revision + 1);
    client.socket.on("roomUpdate", refresh);
    return (): void => {
      client.socket.off("roomUpdate", refresh);
    };
  }, [client]);

  const store: PlayerStatusStore = getPlayerStatusStore(client);
  const statuses: PlayerStatuses = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  const progressStore: PlayerProgressStore = getPlayerProgressStore(client);
  const roomProgress: RoomProgress = useSyncExternalStore(
    progressStore.subscribe,
    progressStore.getSnapshot,
    progressStore.getSnapshot,
  );

  const goalsStore: ClientStore<PlayerGoals | null> =
    getPlayerGoalsStore(client);
  // Null when another website hosts the room.
  const goals: PlayerGoals | null = useSyncExternalStore(
    goalsStore.subscribe,
    goalsStore.getSnapshot,
    goalsStore.getSnapshot,
  );

  const activity: RoomActivity | null = useRoomActivity(client);
  const roomId: string | null = useRoomId(client);

  const { available, checksUntilNext }: HintBudget = getHintBudget(client.room);
  const self: Player = client.players.self;
  const players: Player[] = (client.players.teams[self.team] ?? []).filter(
    (player: Player): boolean => player.slot !== 0,
  );

  return (
    <Paper withBorder p="lg" h="100%" display="flex">
      <Stack flex={1} miw={0}>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={2} size="h4">
              {self.alias}
            </Title>
            <Text size="sm" c="dimmed">
              {self.game}
            </Text>
          </div>
          <Badge color="green" variant="light" flex="none">
            Connected
          </Badge>
        </Group>
        <Table variant="vertical" withTableBorder>
          <Table.Tbody>
            <Table.Tr>
              <Table.Th>Server</Table.Th>
              <Table.Td>{server}</Table.Td>
            </Table.Tr>
            {goals !== null && (
              <Table.Tr>
                <Table.Th>Your goal</Table.Th>
                <Table.Td>
                  <PlayerGoalText goal={goals.get(self.slot) ?? null} />
                </Table.Td>
              </Table.Tr>
            )}
            <Table.Tr>
              <Table.Th>Available hints</Table.Th>
              <Table.Td>{available ?? "Unlimited"}</Table.Td>
            </Table.Tr>
            {available !== null && (
              <Table.Tr>
                <Table.Th>Next hint in</Table.Th>
                <Table.Td>{formatChecks(checksUntilNext)}</Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
        <ScrollArea.Autosize mah={PLAYERS_HEIGHT} type="auto">
          <Table withTableBorder stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Players ({players.length})</Table.Th>
                <Table.Th>
                  <Group gap={6} wrap="nowrap">
                    Game
                    {/* The rooms of this website tell it all the time. */}
                    {activity === null && (
                      <Button
                        size="compact-xs"
                        variant="default"
                        title="Get everyone's progress. This sends !status, which the whole room sees in chat."
                        onClick={progressStore.refresh}
                      >
                        Update %
                      </Button>
                    )}
                  </Group>
                </Table.Th>
                <Table.Th>Status</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {players.map((player: Player): ReactElement => {
                const status: PlayerStatus | undefined = statuses.get(
                  player.slot,
                );
                const playerActivity: PlayerActivity | undefined =
                  activity?.players[String(player.slot)];
                const progress: PlayerProgress | undefined = playerActivity
                  ? { ...playerActivity, exact: true }
                  : roomProgress.get(player.slot);
                const name: ReactElement = (
                  <ColoredPart {...playerPart(player, self, player.alias)} />
                );
                return (
                  <Table.Tr key={player.slot}>
                    <Table.Td>
                      {roomId === null ? (
                        name
                      ) : (
                        <PlayerFiles
                          roomId={roomId}
                          slot={player.slot}
                          name={player.alias}
                          game={player.game}
                        >
                          {name}
                        </PlayerFiles>
                      )}
                      {player.slot === self.slot && (
                        <Text span inherit c="dimmed">
                          {" "}
                          (you)
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {player.game}
                      {progress && (
                        <Text
                          span
                          inherit
                          c="dimmed"
                          title={describeChecks(progress)}
                        >
                          {" "}
                          {toPercentage(progress)}%
                        </Text>
                      )}
                      {goals !== null && (
                        <PlayerGoalText
                          goal={goals.get(player.slot) ?? null}
                          size="xs"
                          label="Goal: "
                        />
                      )}
                    </Table.Td>
                    <Table.Td>
                      {status && <PlayerStatusBadge status={status} />}
                      {playerActivity && (
                        <LastCheck activity={playerActivity} />
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </ScrollArea.Autosize>
        <Button variant="default" mt="auto" onClick={onDisconnect}>
          Disconnect
        </Button>
      </Stack>
    </Paper>
  );
}
