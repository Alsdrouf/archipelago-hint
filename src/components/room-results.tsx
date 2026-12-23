"use client";

import type { HistoryRow, RoomActivity } from "@api/contract";
import { Card, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import type { Client } from "archipelago.js";
import { useMemo, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { ProgressChart } from "@/components/progress-chart";
import { formatDuration, formatTime } from "@/lib/format";
import { toHintPlayer, type HintPlayer } from "@/lib/hint-store";
import { toPercentage } from "@/lib/player-progress";
import {
  getProgressLines,
  getResults,
  type PlayerResult,
  type ProgressLine,
} from "@/lib/room-results";
import { playerPart } from "@/lib/server-feed";

type RoomResultsProps = {
  client: Client;
  activity: RoomActivity;
  history: readonly HistoryRow[];
};

type RoomRecord = {
  title: string;
  value: (result: PlayerResult) => number;
  format: (value: number) => string;
};

const RECORDS: readonly RoomRecord[] = [
  {
    title: "Most items for others",
    value: ({ sent }: PlayerResult): number => sent,
    format: (count: number): string =>
      `${String(count)} ${count === 1 ? "item" : "items"}`,
  },
  {
    title: "Longest play time",
    value: ({ activity }: PlayerResult): number => activity.playedSeconds,
    format: formatDuration,
  },
  {
    title: "Longest break between checks",
    value: ({ longestBreak }: PlayerResult): number => longestBreak,
    format: formatDuration,
  },
];

function describeFinish({ activity }: PlayerResult): string {
  if (activity.finishedAt === null) return "Not yet";
  return activity.finishedAt === 0
    ? "Yes"
    : formatTime(new Date(activity.finishedAt * 1000).toISOString());
}

/** How the game went, or how it goes until now. */
export function RoomResults({
  client,
  activity,
  history,
}: RoomResultsProps): ReactElement {
  const results: PlayerResult[] = useMemo(
    (): PlayerResult[] => getResults(activity, history),
    [activity, history],
  );
  const lines: ProgressLine[] = useMemo(
    (): ProgressLine[] => getProgressLines(activity, history),
    [activity, history],
  );
  const { self } = client.players;
  const player = (slot: number): ReactElement => {
    const found: HintPlayer = toHintPlayer(client, slot);
    return <ColoredPart {...playerPart(found, self, found.name)} />;
  };
  const [winner]: PlayerResult[] = results;
  const isOver: boolean = results.every(
    ({ place }: PlayerResult): boolean => place !== null,
  );

  return (
    <Stack>
      <Title order={3} size="h4">
        {isOver ? "Everyone reached their goal" : "The game until now"}
      </Title>
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
        <Card withBorder>
          <Text size="sm" c="dimmed">
            First at the goal
          </Text>
          <Text fw={600}>
            {winner && winner.place !== null
              ? player(winner.slot)
              : "Nobody yet"}
          </Text>
        </Card>
        {RECORDS.map(({ title, value, format }: RoomRecord): ReactElement => {
          const best: PlayerResult | undefined = results.toSorted(
            (a: PlayerResult, b: PlayerResult): number => value(b) - value(a),
          )[0];
          return (
            <Card key={title} withBorder>
              <Text size="sm" c="dimmed">
                {title}
              </Text>
              <Text fw={600}>
                {best && value(best) > 0 ? (
                  <>
                    {player(best.slot)}, {format(value(best))}
                  </>
                ) : (
                  "Nobody yet"
                )}
              </Text>
            </Card>
          );
        })}
      </SimpleGrid>
      {lines.length > 0 && (
        <div>
          <Text size="sm" fw={600} mb="xs">
            Checks done
          </Text>
          <ProgressChart
            lines={lines}
            nameOf={(slot: number): string => toHintPlayer(client, slot).name}
          />
        </div>
      )}
      <Table.ScrollContainer minWidth={760}>
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>#</Table.Th>
              <Table.Th>Player</Table.Th>
              <Table.Th>Goal</Table.Th>
              <Table.Th>Checks</Table.Th>
              <Table.Th>Played</Table.Th>
              <Table.Th title="Items found for others">Sent</Table.Th>
              <Table.Th title="Items that others found for them">
                Received
              </Table.Th>
              <Table.Th title="The longest time between two checks">
                Longest break
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {results.map((result: PlayerResult): ReactElement => {
              const { slot, place, sent, received, longestBreak } = result;
              const { checked, total, playedSeconds } = result.activity;
              return (
                <Table.Tr key={slot}>
                  <Table.Td>{place ?? "–"}</Table.Td>
                  <Table.Td>{player(slot)}</Table.Td>
                  <Table.Td>{describeFinish(result)}</Table.Td>
                  <Table.Td>
                    {checked} of {total} (
                    {toPercentage({ checked, total, exact: true })}%)
                  </Table.Td>
                  <Table.Td>{formatDuration(playedSeconds)}</Table.Td>
                  <Table.Td>{sent}</Table.Td>
                  <Table.Td>{received}</Table.Td>
                  <Table.Td>
                    {longestBreak > 0 ? formatDuration(longestBreak) : "–"}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Text size="xs" c="dimmed">
        Items that a release or a collect gave out at once don&apos;t count as
        sent or received. Play time and times are only known since this website
        keeps them.
      </Text>
    </Stack>
  );
}
