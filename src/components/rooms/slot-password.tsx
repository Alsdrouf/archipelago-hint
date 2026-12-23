"use client";

import {
  ROOM_PASSWORD_MAX,
  SLOT_PASSWORD_MIN,
  type RoomPlayer,
  type SlotPasswordChange,
  type SlotPasswordResponse,
} from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Modal,
  PasswordInput,
  Stack,
  Text,
} from "@mantine/core";
import {
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { callApi, errorMessage } from "@/lib/api";

type SlotPasswordFormProps = {
  text: string;
  label: string;
  button: string;
  error?: string | null;
  sending?: boolean;
  minLength?: number;
  autoComplete: "new-password" | "off";
  /** Another button, before the others. */
  extra?: ReactElement | false;
  onSubmit: (password: string) => void;
  onClose: () => void;
};

function SlotPasswordForm({
  text,
  label,
  button,
  error = null,
  sending = false,
  minLength = 1,
  autoComplete,
  extra,
  onSubmit,
  onClose,
}: SlotPasswordFormProps): ReactElement {
  const [password, setPassword] = useState<string>("");
  const isComplete: boolean = password.length >= minLength;
  return (
    <form
      onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault();
        if (isComplete && !sending) onSubmit(password);
      }}
    >
      <Stack>
        <Text size="sm">{text}</Text>
        <PasswordInput
          label={label}
          value={password}
          maxLength={ROOM_PASSWORD_MAX}
          autoComplete={autoComplete}
          data-autofocus
          disabled={sending}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            setPassword(event.currentTarget.value)
          }
        />
        {error !== null && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          {extra}
          <Button variant="default" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button type="submit" loading={sending} disabled={!isComplete}>
            {button}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** Sets, changes or removes the password of a slot. */
export function SlotPasswordModal({
  roomId,
  player: { slot, name, hasPassword },
  onClose,
}: {
  roomId: string;
  player: RoomPlayer;
  onClose: () => void;
}): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [needsRestart, setNeedsRestart] = useState<boolean>(false);

  async function send(change: SlotPasswordChange | null): Promise<void> {
    setSending(true);
    setError(null);
    try {
      const response = (await callApi(
        change === null ? "DELETE" : "PUT",
        `/rooms/${roomId}/players/${String(slot)}/password`,
        change === null ? {} : { body: change },
      )) as SlotPasswordResponse;
      if (response.needsRestart) setNeedsRestart(true);
      else onClose();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal opened onClose={onClose} title={`Password of ${name}`}>
      {needsRestart ? (
        <Stack>
          <Text size="sm">
            It is saved, but only counts once the admin restarts the room.
          </Text>
          <Group justify="flex-end">
            <Button onClick={onClose}>Close</Button>
          </Group>
        </Stack>
      ) : (
        <SlotPasswordForm
          text={`Nobody can then connect as ${name} without it. Enter it in your game where it asks for the password, in place of the room's. Games that are connected now stay connected.`}
          label={`New password, at least ${String(SLOT_PASSWORD_MIN)} characters`}
          button="Save"
          error={error}
          sending={sending}
          minLength={SLOT_PASSWORD_MIN}
          autoComplete="new-password"
          extra={
            hasPassword && (
              <Button
                variant="light"
                color="red"
                disabled={sending}
                onClick={(): void => void send(null)}
              >
                Remove
              </Button>
            )
          }
          onSubmit={(password: string): void => void send({ password })}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

/** Asks for the password of a slot, to open its hints. */
export function EnterPasswordModal({
  name,
  onEnter,
  onClose,
}: {
  name: string;
  onEnter: (password: string) => void;
  onClose: () => void;
}): ReactElement {
  return (
    <Modal opened onClose={onClose} title={`Open the hints of ${name}`}>
      <SlotPasswordForm
        text={`${name} has set a password.`}
        label="Password"
        button="Open"
        autoComplete="off"
        onSubmit={onEnter}
        onClose={onClose}
      />
    </Modal>
  );
}
