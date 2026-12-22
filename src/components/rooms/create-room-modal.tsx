"use client";

import { GAME_BYTES_MAX, ROOM_NAME_MAX } from "@api/contract";
import {
  Alert,
  Button,
  FileInput,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useRouter } from "next/navigation";
import {
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { callApi, errorMessage } from "@/lib/api";

/** Uploads a generated game. */
export function CreateRoomModal({
  onClose,
}: {
  onClose: () => void;
}): ReactElement {
  const router = useRouter();
  const [name, setName] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function create(): Promise<void> {
    if (file === null || sending) return;
    if (file.size > GAME_BYTES_MAX) {
      setError("This file is too large. A game can be up to 64 MB.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const { id } = (await callApi(
        "POST",
        `/rooms?name=${encodeURIComponent(name.trim())}`,
        { file },
      )) as { id: string };
      router.push(`/rooms/${id}`);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setSending(false);
    }
  }

  return (
    <Modal opened onClose={onClose} title="Host a game">
      <form
        onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
          event.preventDefault();
          void create();
        }}
      >
        <Stack>
          <TextInput
            label="Room name"
            value={name}
            maxLength={ROOM_NAME_MAX}
            disabled={sending}
            data-autofocus
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setName(event.currentTarget.value)
            }
          />
          <FileInput
            label="Generated game"
            description="The AP_….zip from the output folder of Archipelago."
            placeholder="Choose a file"
            accept=".zip"
            clearable
            value={file}
            disabled={sending}
            onChange={setFile}
          />
          {error !== null && <Alert color="red">{error}</Alert>}
          <Text size="sm" c="dimmed">
            Only people with the link can find the room, until you list it for
            everyone.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={sending}
              disabled={name.trim() === "" || file === null}
            >
              Create room
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
