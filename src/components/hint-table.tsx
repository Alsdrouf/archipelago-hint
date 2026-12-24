"use client";

import { Group, Stack, Table, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { CardTable, type Column } from "@/components/card-table";
import { ClickableRow } from "@/components/clickable-row";
import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { PriorityButton } from "@/components/priority-button";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintPlayer, RoomHint } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";

const COLUMNS: readonly Column[] = [
  { name: "Priority", isShort: true },
  { name: "State", isShort: true },
  "Item",
  "For",
  "Location",
  "In the world of",
  "Needs first",
  { name: "Unlocks", title: "Hints that wait for this one" },
];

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
    <CardTable
      columns={COLUMNS}
      minWidth={960}
      maxHeight={560}
      highlightOnHover
    >
      {hints.map((hint: LinkedHint): ReactElement => (
        <ClickableRow key={hint.id} onOpen={(): void => onEdit(hint)}>
          <Table.Td>
            {!hint.found && (
              <Group gap={4} wrap="nowrap">
                <PriorityButton hint={hint} self={self} onChange={onPriority} />
                <Stack gap={0} fz="xs">
                  {hint.wantedBy.map((player: HintPlayer): ReactElement => (
                    <span key={player.slot}>{name(player)}</span>
                  ))}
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
              {hint.needs.map((need: RoomHint): ReactElement => (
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
              ))}
              {hint.missing
                .filter(
                  (item: string): boolean =>
                    !hint.needs.some(
                      (need: RoomHint): boolean => need.item === item,
                    ),
                )
                .map((item: string): ReactElement => (
                  <Text key={item} size="sm" title="Not received yet">
                    <ColoredPart kind="progression" text={item} />
                  </Text>
                ))}
            </Stack>
          </Table.Td>
          <Table.Td>{hint.unlocks > 0 ? hint.unlocks : ""}</Table.Td>
        </ClickableRow>
      ))}
    </CardTable>
  );
}
