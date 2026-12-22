"use client";

import type { RoomManagement } from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Pill,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { callApi, errorMessage } from "@/lib/api";

type RoomModeratorsProps = {
  roomId: string;
  management: RoomManagement;
  onChange: () => void;
};

/** Who manages a room. Only admins can change that. */
export function RoomModerators({
  roomId,
  management: { owner, moderators, canChooseModerators },
  onChange,
}: RoomModeratorsProps): ReactElement {
  const [username, setUsername] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await action();
      onChange();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    }
  }

  return (
    <Stack>
      <Text size="sm">Hosted by {owner ?? "a deleted account"}.</Text>
      {moderators.length > 0 && (
        <Group gap="xs">
          <Text size="sm">Also managed by</Text>
          {moderators.map(({ id, username: name }): ReactElement => (
            <Pill
              key={id}
              withRemoveButton={canChooseModerators}
              removeButtonProps={{ "aria-label": `Remove ${name}` }}
              onRemove={(): void =>
                void run((): Promise<unknown> =>
                  callApi("DELETE", `/rooms/${roomId}/moderators/${id}`),
                )
              }
            >
              {name}
            </Pill>
          ))}
        </Group>
      )}
      {canChooseModerators && (
        <form
          onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
            event.preventDefault();
            void run(async (): Promise<void> => {
              await callApi("POST", `/rooms/${roomId}/moderators`, {
                body: { username },
              });
              setUsername("");
            });
          }}
        >
          <Group gap="xs" align="flex-end">
            <TextInput
              label="Let another moderator manage this room"
              placeholder="Username"
              value={username}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setUsername(event.currentTarget.value)
              }
            />
            <Button
              type="submit"
              variant="default"
              disabled={username.trim() === ""}
            >
              Add
            </Button>
          </Group>
        </form>
      )}
      {error !== null && <Alert color="red">{error}</Alert>}
    </Stack>
  );
}
