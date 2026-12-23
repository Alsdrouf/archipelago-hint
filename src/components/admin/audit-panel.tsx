"use client";

import {
  AUDIT_PROBLEMS,
  type AuditAction,
  type AuditActor,
  type AuditEntry,
  type AuditFilter,
  type AuditResponse,
} from "@api/contract";
import {
  Badge,
  Group,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { AdminGate } from "@/components/admin-gate";
import { SearchedTable } from "@/components/admin/searched-table";
import { Breadcrumb } from "@/components/breadcrumb";
import { formatTime } from "@/lib/format";

const REFRESH_MS: number = 15_000;

const FILTERS: { value: AuditFilter; label: string }[] = [
  { value: "problems", label: "Problems" },
  { value: "security", label: "Sign-in and security" },
  { value: "rooms", label: "Rooms" },
  { value: "players", label: "Players" },
  { value: "games", label: "Games and ROMs" },
  { value: "website", label: "Website" },
];

const ACTIONS: Record<AuditAction, string> = {
  "room.create": "Room created",
  "room.import": "Room created from a file",
  "room.change": "Room changed",
  "room.generate": "Game generation started",
  "room.generate-failed": "Game generation failed",
  "room.cancel": "Game generation stopped",
  "room.reopen": "Back to the lobby",
  "room.start": "Room started",
  "room.stop": "Room stopped",
  "room.restart": "Room restarted",
  "room.command": "Console command",
  "room.discord": "Discord changed",
  "room.back-up": "Backup made",
  "room.restore": "Backup restored",
  "room.open": "Kept room opened",
  "room.delete": "Room deleted",
  "room.crash": "Room crashed",
  "player.add": "Settings added",
  "player.change": "Settings changed",
  "player.remove": "Settings removed",
  "apworld.add": "Game file sent",
  "apworld.approve": "Game file approved",
  "apworld.refuse": "Game file refused",
  "apworld.remove": "Game file removed",
  "rom.add": "ROM added",
  "rom.remove": "ROM removed",
  "sign-in": "Signed in",
  "sign-in.password": "Right password, then asked for the code",
  "sign-in.failed": "Sign-in failed",
  "sign-in.blocked": "Blocked after too many wrong passwords",
  "password.change": "Password changed",
  "password.reset": "Password reset on the server",
  "two-factor.on": "Two-step sign-in turned on",
  "two-factor.off": "Two-step sign-in turned off",
  "two-factor.codes": "New backup codes made",
  "passkey.add": "Passkey added",
  "passkey.remove": "Passkey removed",
  "requests.blocked": "Blocked after too many requests",
  "website.start": "Website started",
  "website.error": "Something went wrong",
};

const ACTORS: Record<AuditActor, string> = {
  admin: "Admin",
  player: "Player",
  visitor: "Visitor",
  website: "Website",
};

const WRAPPED = { overflowWrap: "anywhere" } as const;

function AuditRow({ entry }: { entry: AuditEntry }): ReactElement {
  const { createdAt, count, actor, action, target, detail } = entry;
  return (
    <Table.Tr>
      <Table.Td style={{ whiteSpace: "nowrap" }}>
        {formatTime(createdAt)}
      </Table.Td>
      <Table.Td>{ACTORS[actor]}</Table.Td>
      <Table.Td>
        <Group gap="xs">
          {AUDIT_PROBLEMS.includes(action) ? (
            <Text span inherit c="red" fw={600}>
              {ACTIONS[action]}
            </Text>
          ) : (
            ACTIONS[action]
          )}
          {count > 1 && (
            <Badge
              variant="light"
              color="gray"
              title="How often in a row. The time is the last one."
              tt="none"
            >
              {count} times
            </Badge>
          )}
        </Group>
      </Table.Td>
      <Table.Td style={WRAPPED}>
        {target}
        {detail !== null && (
          <Text size="sm" c="dimmed" style={{ whiteSpace: "pre-wrap" }}>
            {detail}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function AuditTable(): ReactElement {
  const [kind, setKind] = useState<AuditFilter | null>(null);
  return (
    <SearchedTable<AuditResponse>
      path="/audit"
      nouns={["entry", "entries"]}
      placeholder="Search by name, address or detail"
      minWidth={640}
      refreshMs={REFRESH_MS}
      filter={{
        name: "kind",
        value: kind,
        input: (
          <Select<AuditFilter>
            aria-label="What it is about"
            placeholder="Everything"
            data={FILTERS}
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
          <Table.Th>Details</Table.Th>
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
      <Breadcrumb current="Logs" />
      <Title order={1} size="h2">
        Logs
      </Title>
      <Text c="dimmed">
        What happened on this website in the last 180 days: rooms, players,
        sign-ins and problems. New entries appear by themselves.
      </Text>
      <AdminGate>
        <Paper withBorder p="lg">
          <AuditTable />
        </Paper>
      </AdminGate>
    </Stack>
  );
}
