"use client";

import {
  GAME_BYTES_MAX,
  GAMES_PER_PLAYER_MAX,
  ROOM_NAME_MAX,
  type NewLobby,
  type PreviousRoom,
  type RoomDetails,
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
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import {
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { SLOT_PASSWORDS_TEXT } from "@/components/rooms/room-settings";
import { PreviousChoice } from "@/components/rooms/previous-choice";
import { callApi, errorMessage } from "@/lib/api";

/** Whether players still add their settings, or there is a game already. */
type Way = "lobby" | "upload";

type CreateRoomModalProps = {
  /** The one that it takes the place of. */
  current: RoomDetails | null;
  onClose: () => void;
  onDone: () => void;
};

/** Opens a lobby, or uploads a generated game. */
export function CreateRoomModal({
  current,
  onClose,
  onDone,
}: CreateRoomModalProps): ReactElement {
  const [name, setName] = useState<string>("");
  const [way, setWay] = useState<Way>("lobby");
  const [gamesPerPlayer, setGamesPerPlayer] = useState<number | string>(1);
  /** Null until it is chosen, as there is no way back from one of them. */
  const [previous, setPrevious] = useState<PreviousRoom | null>(
    current === null ? "keep" : null,
  );
  const [slotPasswords, setSlotPasswords] = useState<boolean>(false);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const isComplete: boolean =
    name.trim() !== "" &&
    previous !== null &&
    (way === "upload" ? file !== null : gamesPerPlayer !== "");

  async function create(): Promise<void> {
    if (!isComplete || previous === null || sending) return;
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
        slotPasswords,
        previous,
      };
      const query: string = new URLSearchParams({
        name: lobby.name,
        slotPasswords: String(slotPasswords),
        previous,
      }).toString();
      await (way === "upload" && file !== null
        ? callApi("POST", `/rooms?${query}`, { file })
        : callApi("POST", "/rooms/lobby", { body: lobby }));
      onDone();
      onClose();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setSending(false);
    }
  }

  return (
    <Modal opened onClose={onClose} title="Start a new game">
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
          <Switch
            label="Players can set their own password"
            description={SLOT_PASSWORDS_TEXT}
            checked={slotPasswords}
            disabled={sending}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setSlotPasswords(event.currentTarget.checked)
            }
          />
          {error !== null && <Alert color="red">{error}</Alert>}
          {current !== null && (
            <PreviousChoice
              name={current.name}
              value={previous}
              disabled={sending}
              onChange={setPrevious}
            />
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={sending}
              disabled={!isComplete}
              {...(previous === "delete" && { color: "red" })}
            >
              {previous === "delete" ? "Delete and start" : "Start"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
