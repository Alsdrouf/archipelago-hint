"use client";

import {
  GAMES_PER_PLAYER_MAX,
  HINT_MINUTES_MAX,
  ROOM_NAME_MAX,
  ROOM_PASSWORD_MAX,
  type ReleaseMode,
  type RemainingMode,
  type RoomChange,
  type RoomDetails,
  type RoomManagement,
  type RoomSettings,
} from "@api/contract";
import {
  Alert,
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  type ComboboxItem,
} from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import { useState, type ReactElement } from "react";

import { callApi, errorMessage, ShownError } from "@/lib/api";
import { useUnsaved } from "@/lib/unsaved";

/** Also shown when starting a game. */
export const SLOT_PASSWORDS_TEXT =
  "So that nobody else can connect as them. They choose it when they add their game, or later on this page, and enter it in their game in place of the room's password. You can always set one for them yourself.";

type Values = RoomSettings & {
  name: string;
  gamesPerPlayer: number;
};

const checkNumber =
  (min: number, max: number) =>
  (value: number): string | null =>
    Number.isInteger(value) && value >= min && value <= max
      ? null
      : `Enter a whole number from ${String(min)} to ${String(max)}.`;

type ModeItem<Mode extends string> = ComboboxItem & { value: Mode };

const MODES: ModeItem<ReleaseMode>[] = [
  { value: "auto", label: "By itself at the goal" },
  { value: "goal", label: "When they ask, after the goal" },
  { value: "auto-enabled", label: "By itself at the goal, or any time" },
  { value: "enabled", label: "When they ask, any time" },
  { value: "disabled", label: "Never" },
];
const REMAINING: ModeItem<RemainingMode>[] = [
  { value: "goal", label: "After the goal" },
  { value: "enabled", label: "Any time" },
  { value: "disabled", label: "Never" },
];

type RoomSettingsFormProps = {
  room: RoomDetails;
  management: RoomManagement;
  onChange: () => void;
};

export function RoomSettingsForm({
  room,
  management,
  onChange,
}: RoomSettingsFormProps): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const form: UseFormReturnType<Values> = useForm<Values>({
    initialValues: {
      ...management.settings,
      name: room.name,
      gamesPerPlayer: room.lobby?.gamesPerPlayer ?? 1,
    },
    validate: {
      name: (value: string): string | null =>
        value.trim() === "" ? "Enter a name." : null,
      hintCost: checkNumber(0, 100),
      freeHintMinutes: checkNumber(0, HINT_MINUTES_MAX),
      stuckHintMinutes: checkNumber(0, HINT_MINUTES_MAX),
      gamesPerPlayer: checkNumber(1, GAMES_PER_PLAYER_MAX),
    },
  });
  const settingsChanged: boolean = Object.keys(management.settings).some(
    (key: string): boolean => form.isDirty(key),
  );

  /** Throws when it fails. */
  async function send(values: Values): Promise<void> {
    const { name, gamesPerPlayer, ...settings }: Values = values;
    const change: RoomChange = {
      name,
      gamesPerPlayer,
      // The room only has to restart for these.
      ...(settingsChanged && { settings }),
    };
    await callApi("PATCH", `/rooms/${room.id}`, { body: change });
    form.resetDirty(values);
    onChange();
  }

  async function save(values: Values): Promise<void> {
    setSending(true);
    setError(null);
    try {
      await send(values);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  async function saveFirst(): Promise<void> {
    if (form.validate().hasErrors) {
      throw new ShownError("Correct the settings of the room first.");
    }
    await send(form.getValues());
  }
  useUnsaved(form.isDirty() ? saveFirst : null);

  return (
    <form
      noValidate
      onSubmit={form.onSubmit((values: Values): void => void save(values))}
    >
      <Stack>
        <TextInput
          {...form.getInputProps("name")}
          label="Room name"
          maxLength={ROOM_NAME_MAX}
        />
        {room.lobby !== null && (
          <NumberInput
            {...form.getInputProps("gamesPerPlayer")}
            label="Games for each player"
            min={1}
            max={GAMES_PER_PLAYER_MAX}
            allowDecimal={false}
          />
        )}
        <TextInput
          {...form.getInputProps("password")}
          label="Password"
          description="Players enter it to see this page and in their game. Empty for none. Only you can see it, so tell them."
          maxLength={ROOM_PASSWORD_MAX}
          autoComplete="off"
          spellCheck={false}
        />
        <Switch
          {...form.getInputProps("slotPasswords", { type: "checkbox" })}
          label="Players can set their own password"
          description={SLOT_PASSWORDS_TEXT}
        />
        <NumberInput
          {...form.getInputProps("hintCost")}
          label="Hint cost"
          description="How many of their checks a player has to do for a hint."
          suffix="%"
          min={0}
          max={100}
          allowDecimal={false}
        />
        <NumberInput
          {...form.getInputProps("freeHintMinutes")}
          label="Free hint every"
          description="Minutes that a player really plays. They choose what to use it for. 0 for never."
          suffix=" min"
          min={0}
          max={HINT_MINUTES_MAX}
          step={15}
          allowDecimal={false}
        />
        <NumberInput
          {...form.getInputProps("stuckHintMinutes")}
          label="Hint when stuck for"
          description="Minutes of play without a check. The player is told where an item is that they need early. 0 for never."
          suffix=" min"
          min={0}
          max={HINT_MINUTES_MAX}
          step={15}
          allowDecimal={false}
        />
        <Select
          {...form.getInputProps("releaseMode")}
          label="Release"
          description="Sends out all items left in a player's world."
          data={MODES}
          allowDeselect={false}
        />
        <Select
          {...form.getInputProps("collectMode")}
          label="Collect"
          description="Gets a player all of their items left in other worlds."
          data={MODES}
          allowDeselect={false}
        />
        <Select
          {...form.getInputProps("remainingMode")}
          label="See the remaining items"
          description="Which items are left in a player's world, with !remaining."
          data={REMAINING}
          allowDeselect={false}
        />
        {error !== null && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          {settingsChanged && room.state === "running" && (
            <Text size="sm" c="dimmed">
              Saving restarts the room, so players reconnect.
            </Text>
          )}
          <Button type="submit" loading={sending} disabled={!form.isDirty()}>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
