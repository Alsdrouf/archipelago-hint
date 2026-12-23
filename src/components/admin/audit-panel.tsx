"use client";

import type {
  AuditAction,
  AuditEntry,
  AuditKind,
  AuditResponse,
} from "@api/contract";
import { Paper, Select, Stack, Table, Text, Title } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { AccountGate } from "@/components/account-gate";
import { SearchedTable } from "@/components/admin/searched-table";
import { Breadcrumb } from "@/components/breadcrumb";
import { formatTime } from "@/lib/format";

const KINDS: { value: AuditKind; label: string }[] = [
  { value: "accounts", label: "Accounts" },
  { value: "rooms", label: "Rooms" },
  { value: "games", label: "Games and ROMs" },
];

const ACTIONS: Record<AuditAction, string> = {
  "account.create": "Account created",
  "account.rename": "Username changed",
  "account.role": "Role changed",
  "account.block": "Account blocked",
  "account.unblock": "Account unblocked",
  "account.reset-password": "Password reset",
  "account.two-factor-off": "Two-step sign-in turned off",
  "account.delete": "Account deleted",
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
  "room.add-moderator": "Room moderator added",
  "room.remove-moderator": "Room moderator removed",
  "room.delete": "Room deleted",
  "apworld.add": "Game file sent",
  "apworld.approve": "Game file approved",
  "apworld.reject": "Game file rejected",
  "apworld.remove": "Game file removed",
  "rom.add": "ROM added",
  "rom.remove": "ROM removed",
};

const WRAPPED = { overflowWrap: "anywhere" } as const;

function AuditRow({ entry }: { entry: AuditEntry }): ReactElement {
  const { createdAt, actor, action, target, detail } = entry;
  return (
    <Table.Tr>
      <Table.Td style={{ whiteSpace: "nowrap" }}>
        {formatTime(createdAt)}
      </Table.Td>
      <Table.Td style={WRAPPED}>{actor}</Table.Td>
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
      placeholder="Search by user, room, game or detail"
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

/** Who did what on this website, for admins. */
export function AuditPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Admin log" />
      <Title order={1} size="h2">
        Admin log
      </Title>
      <Text c="dimmed">
        What people did with accounts, rooms and games in the last 180 days.
      </Text>
      <AccountGate adminOnly>
        {(): ReactElement => (
          <Paper withBorder p="lg">
            <AuditTable />
          </Paper>
        )}
      </AccountGate>
    </Stack>
  );
}
