"use client";

import {
  GAMES_PER_PLAYER_MAX,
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

import { callApi, errorMessage } from "@/lib/api";

type Values = RoomSettings & {
  name: string;
  isPublic: boolean;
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
      isPublic: management.isPublic,
      gamesPerPlayer: room.lobby?.gamesPerPlayer ?? 1,
    },
    validate: {
      name: (value: string): string | null =>
        value.trim() === "" ? "Enter a name." : null,
      hintCost: checkNumber(0, 100),
      gamesPerPlayer: checkNumber(1, GAMES_PER_PLAYER_MAX),
    },
  });
  const settingsChanged: boolean = Object.keys(management.settings).some(
    (key: string): boolean => form.isDirty(key),
  );

  async function save(values: Values): Promise<void> {
    const { name, isPublic, gamesPerPlayer, ...settings }: Values = values;
    const change: RoomChange = {
      name,
      isPublic,
      gamesPerPlayer,
      // The room only has to restart for these.
      ...(settingsChanged && { settings }),
    };
    setSending(true);
    setError(null);
    try {
      await callApi("PATCH", `/rooms/${room.id}`, { body: change });
      form.resetDirty(values);
      onChange();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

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
        <Switch
          {...form.getInputProps("isPublic", { type: "checkbox" })}
          label="List this room for everyone"
          description="Otherwise only people with the link can find it."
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
          description="Players enter it in their game. Empty for none. This page shows it."
          maxLength={ROOM_PASSWORD_MAX}
          autoComplete="off"
          spellCheck={false}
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
