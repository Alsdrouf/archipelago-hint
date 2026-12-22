"use client";

import type {
  RoomDetails,
  RoomManagement,
  RoomStateChange,
} from "@api/contract";
import { Alert, Button, Group, Paper, Stack, Tabs, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useRouter } from "next/navigation";
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { RoomBackups } from "@/components/rooms/room-backups";
import { RoomConsole } from "@/components/rooms/room-console";
import { RoomFiles } from "@/components/rooms/room-files";
import { RoomModerators } from "@/components/rooms/room-moderators";
import { RoomSettingsForm } from "@/components/rooms/room-settings";
import { callApi, errorMessage } from "@/lib/api";

type Action = RoomStateChange["action"];

type RoomControlsProps = {
  room: RoomDetails;
  management: RoomManagement;
  onChange: () => void;
};

/** For the people who manage a room. */
export function RoomControls({
  room,
  management,
  onChange,
}: RoomControlsProps): ReactElement {
  const router = useRouter();
  const [sending, setSending] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, remove] = useDisclosure(false);
  const hasGame: boolean = room.lobby === null;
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
            {management.canDelete && (
              <Button
                size="compact-sm"
                variant="light"
                color="red"
                onClick={remove.open}
              >
                Delete
              </Button>
            )}
          </Group>
        </Group>
        {error !== null && <Alert color="red">{error}</Alert>}
        <Tabs
          defaultValue={hasGame ? "console" : "settings"}
          keepMounted={false}
        >
          <Tabs.List mb="md">
            {hasGame && <Tabs.Tab value="console">Console</Tabs.Tab>}
            <Tabs.Tab value="settings">Settings</Tabs.Tab>
            {hasGame && <Tabs.Tab value="backups">Backups</Tabs.Tab>}
            <Tabs.Tab value="managers">Managers</Tabs.Tab>
            {management.otherFiles.length > 0 && (
              <Tabs.Tab value="files">Spoiler and other files</Tabs.Tab>
            )}
          </Tabs.List>
          <Tabs.Panel value="console">
            <RoomConsole roomId={room.id} state={room.state} />
          </Tabs.Panel>
          <Tabs.Panel value="settings">
            <RoomSettingsForm
              room={room}
              management={management}
              onChange={onChange}
            />
          </Tabs.Panel>
          <Tabs.Panel value="backups">
            <RoomBackups roomId={room.id} />
          </Tabs.Panel>
          <Tabs.Panel value="managers">
            <RoomModerators
              roomId={room.id}
              management={management}
              onChange={onChange}
            />
          </Tabs.Panel>
          <Tabs.Panel value="files">
            <RoomFiles roomId={room.id} files={management.otherFiles} />
          </Tabs.Panel>
        </Tabs>
      </Stack>
      {deleting && (
        <ConfirmModal
          confirmation={{
            title: `Delete ${room.name}?`,
            text: "This can't be undone. The game, its progress and all backups are deleted.",
            button: "Delete",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `/rooms/${room.id}`);
            router.push("/rooms");
          }}
          onClose={remove.close}
        />
      )}
    </Paper>
  );
}
