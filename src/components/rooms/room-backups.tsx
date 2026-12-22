"use client";

import type { Backup, BackupReason, BackupsResponse } from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { callApi, errorMessage } from "@/lib/api";
import { formatBytes, formatTime } from "@/lib/format";
import { useApi, type ApiData } from "@/lib/use-api";

const REASONS: Record<BackupReason, string> = {
  auto: "By itself",
  manual: "By hand",
  restore: "Before going back",
};

/** Earlier progress of a room, to go back to. */
export function RoomBackups({ roomId }: { roomId: string }): ReactElement {
  const path = `/rooms/${roomId}/backups`;
  const {
    data,
    error: loadError,
    reload,
  }: ApiData<BackupsResponse> = useApi<BackupsResponse>(path);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Backup | null>(null);
  const error: string | null = saveError ?? loadError;

  async function backUp(): Promise<void> {
    setSaving(true);
    setSaveError(null);
    try {
      await callApi("POST", path);
      reload();
    } catch (failure: unknown) {
      setSaveError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          Made every hour while people play, and when the room stops.
        </Text>
        <Button
          size="compact-sm"
          variant="default"
          loading={saving}
          onClick={(): void => void backUp()}
        >
          Back up now
        </Button>
      </Group>
      {error !== null && <Alert color="red">{error}</Alert>}
      {data === null && error === null && (
        <Loader size="sm" aria-label="Loading backups" />
      )}
      {data?.backups.length === 0 && (
        <Text size="sm" c="dimmed" py="md" ta="center">
          No backups yet.
        </Text>
      )}
      {data !== null && data.backups.length > 0 && (
        <ScrollArea.Autosize mah={360}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Made</Table.Th>
                <Table.Th>Why</Table.Th>
                <Table.Th>Size</Table.Th>
                <Table.Th aria-label="Actions" />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.backups.map((backup: Backup): ReactElement => (
                <Table.Tr key={backup.name}>
                  <Table.Td>{formatTime(backup.createdAt)}</Table.Td>
                  <Table.Td>{REASONS[backup.reason]}</Table.Td>
                  <Table.Td>{formatBytes(backup.size)}</Table.Td>
                  <Table.Td ta="right">
                    <Button
                      size="compact-sm"
                      variant="default"
                      onClick={(): void => setChosen(backup)}
                    >
                      Go back to this
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea.Autosize>
      )}
      {chosen !== null && (
        <ConfirmModal
          confirmation={{
            title: `Go back to ${formatTime(chosen.createdAt)}?`,
            text: "Everything done in the room since then is undone, for all players. The progress of now is backed up first.",
            button: "Go back",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi(
              "POST",
              `${path}/${encodeURIComponent(chosen.name)}/restore`,
            );
            reload();
          }}
          onClose={(): void => setChosen(null)}
        />
      )}
    </Stack>
  );
}
