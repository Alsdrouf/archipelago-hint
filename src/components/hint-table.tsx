"use client";

import { Button, Group, Stack, Table, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { PriorityButton } from "@/components/priority-button";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintPlayer, RoomHint } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";

type HintTableProps = {
  hints: readonly LinkedHint[];
  self: { slot: number };
  onEdit: (hint: LinkedHint) => void;
  onPriority: (hint: RoomHint, wanted: boolean) => void;
};

export function HintTable({
  hints,
  self,
  onEdit,
  onPriority,
}: HintTableProps): ReactElement {
  const name = (player: HintPlayer): ReactElement => (
    <ColoredPart {...playerPart(player, self, player.name)} />
  );

  return (
    <Table.ScrollContainer minWidth={960} maxHeight={560}>
      <Table stickyHeader highlightOnHover verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Priority</Table.Th>
            <Table.Th>State</Table.Th>
            <Table.Th>Item</Table.Th>
            <Table.Th>For</Table.Th>
            <Table.Th>Location</Table.Th>
            <Table.Th>In the world of</Table.Th>
            <Table.Th>Needs first</Table.Th>
            <Table.Th>
              <Text span inherit title="Hints that wait for this one">
                Unlocks
              </Text>
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {hints.map(
            (hint: LinkedHint): ReactElement => (
              <Table.Tr key={hint.id}>
                <Table.Td>
                  {!hint.found && (
                    <Group gap={4} wrap="nowrap">
                      <PriorityButton
                        hint={hint}
                        self={self}
                        onChange={onPriority}
                      />
                      <Stack gap={0} fz="xs">
                        {hint.wantedBy.map(
                          (player: HintPlayer): ReactElement => (
                            <span key={player.slot}>{name(player)}</span>
                          ),
                        )}
                      </Stack>
                    </Group>
                  )}
                </Table.Td>
                <Table.Td>
                  <HintStateBadge state={hint.state} />
                </Table.Td>
                <Table.Td>
                  <ColoredPart kind={hint.kind} text={hint.item} />
                </Table.Td>
                <Table.Td>{name(hint.receiver)}</Table.Td>
                <Table.Td>
                  <ColoredPart kind="location" text={hint.location} />
                  {hint.entrance && (
                    <Text size="xs" c="dimmed">
                      Entrance: {hint.entrance}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>{name(hint.finder)}</Table.Td>
                <Table.Td>
                  <Stack gap={4} align="flex-start">
                    {hint.needs.map(
                      (need: RoomHint): ReactElement => (
                        <Text
                          key={need.id}
                          size="sm"
                          td={need.found ? "line-through" : undefined}
                          c={need.found ? "dimmed" : undefined}
                          title={`${need.location}, in ${need.finder.name}'s world`}
                        >
                          {need.found ? (
                            need.item
                          ) : (
                            <ColoredPart kind={need.kind} text={need.item} />
                          )}
                        </Text>
                      ),
                    )}
                    {!hint.found && (
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        ml={-8}
                        aria-label={`Set what ${hint.item} at ${hint.location} needs first`}
                        onClick={(): void => onEdit(hint)}
                      >
                        {hint.needs.length > 0 ? "Edit" : "Set"}
                      </Button>
                    )}
                  </Stack>
                </Table.Td>
                <Table.Td>{hint.unlocks > 0 ? hint.unlocks : ""}</Table.Td>
              </Table.Tr>
            ),
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
