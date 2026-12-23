"use client";

import type {
  AuditAction,
  AuditActor,
  AuditEntry,
  AuditKind,
  AuditResponse,
} from "@api/contract";
import { Paper, Select, Stack, Table, Text, Title } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { AdminGate } from "@/components/admin-gate";
import { SearchedTable } from "@/components/admin/searched-table";
import { Breadcrumb } from "@/components/breadcrumb";
import { formatTime } from "@/lib/format";

const KINDS: { value: AuditKind; label: string }[] = [
  { value: "rooms", label: "Rooms" },
  { value: "players", label: "Players" },
  { value: "games", label: "Games and ROMs" },
];

const ACTIONS: Record<AuditAction, string> = {
  "room.create": "Room created",
  "room.import": "Room created from a file",
  "room.change": "Room changed",
  "room.generate": "Game generation started",
  "room.cancel": "Game generation stopped",
  "room.start": "Room started",
  "room.stop": "Room stopped",
  "room.restart": "Room restarted",
  "room.command": "Console command",
  "room.back-up": "Backup made",
  "room.restore": "Backup restored",
  "room.open": "Kept room opened",
  "room.delete": "Room deleted",
  "player.add": "Settings added",
  "player.change": "Settings changed",
  "player.remove": "Settings removed",
  "apworld.add": "Game file sent",
  "apworld.approve": "Game file approved",
  "apworld.refuse": "Game file refused",
  "apworld.remove": "Game file removed",
  "rom.add": "ROM added",
  "rom.remove": "ROM removed",
};

const ACTORS: Record<AuditActor, string> = {
  admin: "Admin",
  player: "Player",
};

const WRAPPED = { overflowWrap: "anywhere" } as const;

function AuditRow({ entry }: { entry: AuditEntry }): ReactElement {
  const { createdAt, actor, action, target, detail } = entry;
  return (
    <Table.Tr>
      <Table.Td style={{ whiteSpace: "nowrap" }}>
        {formatTime(createdAt)}
      </Table.Td>
      <Table.Td>{ACTORS[actor]}</Table.Td>
      <Table.Td>{ACTIONS[action]}</Table.Td>
      <Table.Td style={WRAPPED}>
        {target}
        {detail !== null && (
          <Text size="sm" c="dimmed">
            {detail}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function AuditTable(): ReactElement {
  const [kind, setKind] = useState<AuditKind | null>(null);
  return (
    <SearchedTable<AuditResponse>
      path="/audit"
      nouns={["entry", "entries"]}
      placeholder="Search by player, room, game or detail"
      minWidth={640}
      filter={{
        name: "kind",
        value: kind,
        input: (
          <Select<AuditKind>
            aria-label="What it is about"
            placeholder="Everything"
            data={KINDS}
            value={kind}
            clearable
            onChange={setKind}
          />
        ),
      }}
      head={
        <Table.Tr>
          <Table.Th>When</Table.Th>
          <Table.Th>Who</Table.Th>
          <Table.Th>What</Table.Th>
          <Table.Th>On</Table.Th>
        </Table.Tr>
      }
    >
      {({ entries }: AuditResponse): ReactElement[] =>
        entries.map((entry: AuditEntry): ReactElement => (
          <AuditRow key={entry.id} entry={entry} />
        ))
      }
    </SearchedTable>
  );
}

/** What happened on this website, for the admin. */
export function AuditPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Admin log" />
      <Title order={1} size="h2">
        Admin log
      </Title>
      <Text c="dimmed">
        What you and the players did with rooms and games in the last 180 days.
      </Text>
      <AdminGate>
        <Paper withBorder p="lg">
          <AuditTable />
        </Paper>
      </AdminGate>
    </Stack>
  );
}
