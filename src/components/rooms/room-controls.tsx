"use client";

import type {
  RoomDetails,
  RoomManagement,
  RoomPlayer,
  RoomStateChange,
} from "@api/contract";
import { Alert, Button, Group, Paper, Stack, Tabs, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useState, type ReactElement } from "react";

import { RoomLogs } from "@/components/admin/audit-table";
import { ConfirmModal } from "@/components/confirm-modal";
import { ReopenModal } from "@/components/rooms/reopen-modal";
import { RoomBackups } from "@/components/rooms/room-backups";
import { RoomConsole } from "@/components/rooms/room-console";
import { RoomDiscord } from "@/components/rooms/room-discord";
import { RoomFiles } from "@/components/rooms/room-files";
import { RoomSettingsForm } from "@/components/rooms/room-settings";
import { callApi, errorMessage } from "@/lib/api";

type Action = RoomStateChange["action"];

type RoomControlsProps = {
  room: RoomDetails;
  management: RoomManagement;
  onChange: () => void;
};

/** For the admin. */
export function RoomControls({
  room,
  management,
  onChange,
}: RoomControlsProps): ReactElement {
  const [sending, setSending] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, remove] = useDisclosure(false);
  const [reopening, reopen] = useDisclosure(false);
  const hasGame: boolean = room.lobby === null;
  /** Not for a game that was made elsewhere, as its settings aren't here. */
  const canReopen: boolean = room.players.some(
    ({ settingsId }: RoomPlayer): boolean => settingsId !== null,
  );
  const isRunning: boolean = room.state === "running";

  async function run(action: Action): Promise<void> {
    setSending(action);
    setError(null);
    try {
      await callApi("POST", `/rooms/${room.id}/state`, { body: { action } });
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(null);
      onChange();
    }
  }

  const button = (action: Action, label: string): ReactElement => (
    <Button
      size="compact-sm"
      variant="default"
      loading={sending === action}
      disabled={sending !== null}
      onClick={(): void => void run(action)}
    >
      {label}
    </Button>
  );

  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between">
          <Title order={2} size="h4">
            Manage this room
          </Title>
          <Group gap="xs">
            {hasGame && !isRunning && button("start", "Start")}
            {isRunning && button("restart", "Restart")}
            {/* A room that sleeps would otherwise wake up again. */}
            {hasGame && room.state !== "stopped" && button("stop", "Stop")}
            {canReopen && (
              <Button size="compact-sm" variant="default" onClick={reopen.open}>
                Back to the lobby
              </Button>
            )}
            <Button
              size="compact-sm"
              variant="light"
              color="red"
              onClick={remove.open}
            >
              Delete
            </Button>
          </Group>
        </Group>
        {error !== null && <Alert color="red">{error}</Alert>}
        <Tabs
          defaultValue={hasGame ? "console" : "settings"}
          keepMounted={false}
          // The default mode stops what runs in hidden tabs, also knowing of changes.
          keepMountedMode="display-none"
        >
          <Tabs.List mb="md">
            {hasGame && <Tabs.Tab value="console">Console</Tabs.Tab>}
            <Tabs.Tab value="settings">Settings</Tabs.Tab>
            <Tabs.Tab value="log">Logs</Tabs.Tab>
            <Tabs.Tab value="discord">Discord</Tabs.Tab>
            {hasGame && <Tabs.Tab value="backups">Backups</Tabs.Tab>}
            {management.otherFiles.length > 0 && (
              <Tabs.Tab value="files">Spoiler and other files</Tabs.Tab>
            )}
          </Tabs.List>
          <Tabs.Panel value="console">
            <RoomConsole
              roomId={room.id}
              state={room.state}
              players={room.players}
              roomPassword={management.settings.password}
            />
          </Tabs.Panel>
          {/* These stay, so that changes aren't lost by looking at another tab. */}
          <Tabs.Panel value="settings" keepMounted>
            <RoomSettingsForm
              room={room}
              management={management}
              onChange={onChange}
            />
          </Tabs.Panel>
          <Tabs.Panel value="log">
            <RoomLogs
              roomId={room.id}
              players={(room.lobby?.entries ?? room.players).map(
                ({ name }): string => name,
              )}
            />
          </Tabs.Panel>
          <Tabs.Panel value="discord" keepMounted>
            <RoomDiscord />
          </Tabs.Panel>
          <Tabs.Panel value="backups">
            <RoomBackups roomId={room.id} />
          </Tabs.Panel>
          <Tabs.Panel value="files">
            <RoomFiles roomId={room.id} files={management.otherFiles} />
          </Tabs.Panel>
        </Tabs>
      </Stack>
      {reopening && (
        <ReopenModal room={room} onClose={reopen.close} onDone={onChange} />
      )}
      {deleting && (
        <ConfirmModal
          confirmation={{
            title: `Delete ${room.name}?`,
            text: "This can't be undone. The game, its progress, its logs and all backups are deleted.",
            button: "Delete",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `/rooms/${room.id}`);
            onChange();
          }}
          onClose={remove.close}
        />
      )}
    </Paper>
  );
}
