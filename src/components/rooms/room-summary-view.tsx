"use client";

import type {
  EntryYaml,
  LobbyEntry,
  PlayerActivity,
  RoomDetails,
  RoomPlayer,
  RoomProgressResponse,
  RoomSummary,
} from "@api/contract";
import {
  Alert,
  Anchor,
  Button,
  Group,
  Loader,
  Progress,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useState, type ReactElement, type ReactNode } from "react";

import { RoomLogs } from "@/components/admin/audit-table";
import { YamlView } from "@/components/games/yaml-view";
import { PartLoader } from "@/components/part-loader";
import { PlayerGoalText } from "@/components/player-goal-text";
import { RoomFiles } from "@/components/rooms/room-files";
import { RoomStateBadge } from "@/components/rooms/room-state-badge";
import { formatAgo, formatDuration, formatTime } from "@/lib/format";
import { playerColor } from "@/lib/player-colors";
import { toPercentage } from "@/lib/player-progress";
import { useApi, type ApiData } from "@/lib/use-api";

const MAX_HEIGHT = "55vh";

type ShownPlayer = Pick<
  RoomPlayer,
  "slot" | "name" | "game" | "goal" | "files" | "settingsId"
>;

/** Those of a lobby get their slots in this order. */
function getPlayers({ lobby, players }: RoomDetails): ShownPlayer[] {
  if (lobby === null) return players;
  return lobby.entries.map(
    ({ id, name, game }: LobbyEntry, index: number): ShownPlayer => ({
      slot: index + 1,
      name,
      game,
      goal: null,
      files: [],
      settingsId: id,
    }),
  );
}

function describeStart({ state, startedAt }: RoomSummary): string {
  if (startedAt === "unknown") return "Not recorded for this older game";
  if (startedAt !== null) return formatTime(startedAt);
  return state === "lobby" ? "Not yet, it's still a lobby" : "Never";
}

function describeActivity({
  lastCheckAt,
  playedSeconds,
  finishedAt,
}: PlayerActivity): string {
  const facts: string[] = [];
  // 0 when it isn't known since when.
  if (finishedAt !== null) {
    facts.push(
      finishedAt === 0
        ? "Goal reached"
        : `Goal reached ${formatAgo(finishedAt)}`,
    );
  }
  if (lastCheckAt !== null) facts.push(`last check ${formatAgo(lastCheckAt)}`);
  if (playedSeconds > 0) facts.push(`played ${formatDuration(playedSeconds)}`);
  const text: string = facts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function PlayerProgress({
  name,
  activity,
}: {
  name: string;
  activity: PlayerActivity;
}): ReactElement {
  const { checked, total, finishedAt } = activity;
  const percentage: number = toPercentage({ checked, total, exact: true });
  const about: string = describeActivity(activity);
  return (
    <Stack gap={4}>
      <Text size="sm">
        {checked} of {total} checks ({percentage}%)
      </Text>
      <Progress
        value={percentage}
        aria-label={`Checks of ${name}`}
        color={finishedAt === null ? "blue" : "green"}
      />
      {about !== "" && (
        <Text size="xs" c="dimmed">
          {about}
        </Text>
      )}
    </Stack>
  );
}

/** Something else in place of the list of players. */
function InsteadOfPlayers({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <Stack>
      <Group justify="space-between">
        <Text fw={600}>{title}</Text>
        <Button size="compact-sm" variant="default" onClick={onBack}>
          Back to the players
        </Button>
      </Group>
      {children}
    </Stack>
  );
}

/** The settings of a player. */
function PlayerYaml({
  roomId,
  player: { name, game, settingsId },
  onBack,
}: {
  roomId: string;
  player: ShownPlayer;
  onBack: () => void;
}): ReactElement {
  const { data, error }: ApiData<EntryYaml> = useApi<EntryYaml>(
    `/rooms/${roomId}/entries/${String(settingsId)}`,
  );
  return (
    <InsteadOfPlayers title={`Settings of ${name} (${game})`} onBack={onBack}>
      {error !== null && <Alert color="red">{error}</Alert>}
      {data === null && error === null && <PartLoader />}
      {data !== null && <YamlView name={name} yaml={data.yaml} />}
    </InsteadOfPlayers>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" component="div">
        {children}
      </Text>
    </div>
  );
}

/** Who plays what in a room, how far they are, and since when. For the admin. */
export function RoomSummaryView({ room }: { room: RoomSummary }): ReactElement {
  const hasGame: boolean =
    room.state !== "lobby" && room.state !== "generating";
  const { data: details, error }: ApiData<RoomDetails> = useApi<RoomDetails>(
    `/rooms/${room.id}/details`,
  );
  const progress: ApiData<RoomProgressResponse> = useApi<RoomProgressResponse>(
    hasGame ? `/rooms/${room.id}/progress` : null,
  );
  /** The logs, or whose settings are open. */
  const [shown, setShown] = useState<ShownPlayer | "log" | null>(null);
  if (shown === "log") {
    return (
      <InsteadOfPlayers
        title="Logs of this room"
        onBack={(): void => setShown(null)}
      >
        <RoomLogs
          roomId={room.id}
          players={room.players.map(({ name }): string => name)}
        />
      </InsteadOfPlayers>
    );
  }
  if (shown !== null) {
    return (
      <PlayerYaml
        roomId={room.id}
        player={shown}
        onBack={(): void => setShown(null)}
      />
    );
  }

  function renderProgress({ slot, name }: ShownPlayer): ReactNode {
    const activity: PlayerActivity | undefined =
      progress.data?.players[String(slot)];
    if (activity) return <PlayerProgress name={name} activity={activity} />;
    return progress.data === null && progress.error === null ? (
      <Loader size="xs" aria-label="Loading the progress" />
    ) : (
      <Text size="sm" c="dimmed">
        Unknown
      </Text>
    );
  }

  const players: ShownPlayer[] = details === null ? [] : getPlayers(details);
  const otherFiles = details?.management?.otherFiles ?? [];
  return (
    <Stack>
      <Group gap="xl" align="flex-start">
        <Fact label="Now">
          {room.isCurrent ? (
            <RoomStateBadge state={room.state} />
          ) : (
            "Kept for later"
          )}
        </Fact>
        <Fact label="Created">{formatTime(room.createdAt)}</Fact>
        <Fact label="First started">{describeStart(room)}</Fact>
        <Fact label="Last active">{formatTime(room.lastActiveAt)}</Fact>
        <Button
          size="compact-sm"
          variant="default"
          ml="auto"
          onClick={(): void => setShown("log")}
        >
          Logs
        </Button>
      </Group>
      {(error ?? progress.error) !== null && (
        <Alert color="red">{error ?? progress.error}</Alert>
      )}
      {details === null && error === null && <PartLoader />}
      {details !== null && players.length === 0 && (
        <Text size="sm" c="dimmed">
          Nobody has added a game.
        </Text>
      )}
      {players.length > 0 && (
        <Table.ScrollContainer minWidth={640} maxHeight={MAX_HEIGHT}>
          <Table stickyHeader verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Player</Table.Th>
                <Table.Th>Game</Table.Th>
                {hasGame && <Table.Th miw={200}>Progress</Table.Th>}
                <Table.Th>Files</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {players.map((player: ShownPlayer): ReactElement => (
                <Table.Tr key={player.slot}>
                  <Table.Td>
                    <Text size="sm" fw={500} c={playerColor(player)}>
                      {player.name}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    {player.game}
                    {player.goal !== null && (
                      <PlayerGoalText
                        goal={player.goal}
                        size="xs"
                        label="Goal: "
                      />
                    )}
                  </Table.Td>
                  {hasGame && <Table.Td>{renderProgress(player)}</Table.Td>}
                  <Table.Td>
                    {player.files.length > 0 ? (
                      <RoomFiles roomId={room.id} files={player.files} />
                    ) : (
                      hasGame && (
                        <Text size="sm" c="dimmed">
                          Needs no file
                        </Text>
                      )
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
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      {otherFiles.length > 0 && (
        <Fact label="Other files, such as the spoiler log">
          <RoomFiles roomId={room.id} files={otherFiles} />
        </Fact>
      )}
    </Stack>
  );
}
