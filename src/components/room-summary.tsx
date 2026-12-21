"use client";

import {
  Badge,
  Button,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import type { Client, Player } from "archipelago.js";
import { useEffect, useState, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { getHintBudget, type HintBudget } from "@/lib/hint-budget";
import { playerPart } from "@/lib/server-feed";

type RoomSummaryProps = {
  client: Client;
  onDisconnect: () => void;
};

function formatChecks(checks: number | null): string {
  if (checks === null) return "Not enough checks left";
  return checks === 1 ? "1 check" : `${String(checks)} checks`;
}

export function RoomSummary({
  client,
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

  const { available, checksUntilNext }: HintBudget = getHintBudget(client.room);
  const self: Player = client.players.self;
  const players: Player[] = (client.players.teams[self.team] ?? []).filter(
    (player: Player): boolean => player.slot !== 0,
  );

  return (
    <Paper withBorder p="lg">
      <Stack>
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
              <Table.Td>{new URL(client.socket.url).host}</Table.Td>
            </Table.Tr>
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
        <Table withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Players ({players.length})</Table.Th>
              <Table.Th>Game</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {players.map(
              (player: Player): ReactElement => (
                <Table.Tr key={player.slot}>
                  <Table.Td>
                    <ColoredPart
                      {...playerPart(player, self, player.alias)}
                    />
                    {player.slot === self.slot && (
                      <Text span inherit c="dimmed">
                        {" "}
                        (you)
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>{player.game}</Table.Td>
                </Table.Tr>
              ),
            )}
          </Table.Tbody>
        </Table>
        <Button variant="default" onClick={onDisconnect}>
          Disconnect
        </Button>
      </Stack>
    </Paper>
  );
}
