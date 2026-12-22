"use client";

import {
  GAME_BYTES_MAX,
  GAMES_PER_PLAYER_MAX,
  ROOM_NAME_MAX,
  type NewLobby,
} from "@api/contract";
import {
  Alert,
  Button,
  FileInput,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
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

/** Whether players still add their settings, or there is a game already. */
type Way = "lobby" | "upload";

/** Opens a lobby, or uploads a generated game. */
export function CreateRoomModal({
  onClose,
}: {
  onClose: () => void;
}): ReactElement {
  const router = useRouter();
  const [name, setName] = useState<string>("");
  const [way, setWay] = useState<Way>("lobby");
  const [gamesPerPlayer, setGamesPerPlayer] = useState<number | string>(1);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const isComplete: boolean =
    name.trim() !== "" &&
    (way === "upload" ? file !== null : gamesPerPlayer !== "");

  async function create(): Promise<void> {
    if (!isComplete || sending) return;
    if (way === "upload" && file !== null && file.size > GAME_BYTES_MAX) {
      setError("This file is too large. A game can be up to 64 MB.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const lobby: NewLobby = {
        name: name.trim(),
        gamesPerPlayer: Number(gamesPerPlayer),
      };
      const { id } = (await (way === "upload" && file !== null
        ? callApi("POST", `/rooms?name=${encodeURIComponent(lobby.name)}`, {
            file,
          })
        : callApi("POST", "/rooms/lobby", { body: lobby }))) as { id: string };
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
          <SegmentedControl<Way>
            fullWidth
            aria-label="What to start with"
            value={way}
            onChange={setWay}
            disabled={sending}
            data={[
              { value: "lobby", label: "Open a lobby" },
              { value: "upload", label: "Upload a game" },
            ]}
          />
          <Text size="sm" c="dimmed">
            {way === "lobby"
              ? "Players add their own settings, and you make the game once everyone is ready."
              : "For a game that you already generated with Archipelago."}
          </Text>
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
          {way === "upload" ? (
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
          ) : (
            <NumberInput
              label="Games for each player"
              description="How many games one person can add."
              value={gamesPerPlayer}
              min={1}
              max={GAMES_PER_PLAYER_MAX}
              allowDecimal={false}
              clampBehavior="strict"
              disabled={sending}
              onChange={setGamesPerPlayer}
            />
          )}
          {error !== null && <Alert color="red">{error}</Alert>}
          <Text size="sm" c="dimmed">
            Only people with the link can find the room, until you list it for
            everyone.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button type="submit" loading={sending} disabled={!isComplete}>
              Create room
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
