"use client";

import {
  ROOM_PASSWORD_MAX,
  SLOT_PASSWORD_MIN,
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
  type ReactNode,
  type SubmitEvent,
} from "react";

import type { SlotOwner } from "@/components/rooms/slot-password-link";
import { callApi, errorMessage } from "@/lib/api";

type PasswordFormProps = {
  text: string;
  label: string;
  button: string;
  error?: string | null;
  sending?: boolean;
  minLength?: number;
  autoComplete: "new-password" | "off";
  /** More fields, before the password. */
  children?: ReactNode;
  /** Another button, before the others. */
  extra?: ReactElement | false;
  /** Whether the other fields are filled in. */
  isReady?: boolean;
  onSubmit: (password: string) => void;
  /** Without it, there is nothing to cancel. */
  onClose?: () => void;
};

export function PasswordForm({
  text,
  label,
  button,
  error = null,
  sending = false,
  minLength = 1,
  autoComplete,
  children,
  extra,
  isReady = true,
  onSubmit,
  onClose,
}: PasswordFormProps): ReactElement {
  const [password, setPassword] = useState<string>("");
  const isComplete: boolean = isReady && password.length >= minLength;
  return (
    <form
      onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault();
        if (isComplete && !sending) onSubmit(password);
      }}
    >
      <Stack>
        <Text size="sm">{text}</Text>
        {children}
        <PasswordInput
          label={label}
          value={password}
          maxLength={ROOM_PASSWORD_MAX}
          autoComplete={autoComplete}
          data-autofocus={children === undefined || undefined}
          disabled={sending}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            setPassword(event.currentTarget.value)
          }
        />
        {error !== null && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          {extra}
          {onClose && (
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
          )}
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
  path,
  player: { name, hasPassword, isOwn },
  isAdmin,
  onClose,
}: {
  /** Of the player in the API. */
  path: string;
  player: SlotOwner;
  isAdmin: boolean;
  onClose: () => void;
}): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<string>("");
  const needsCurrent: boolean = !isOwn && !isAdmin;
  const isReady: boolean = !needsCurrent || current !== "";
  const [needsRestart, setNeedsRestart] = useState<boolean>(false);

  async function send(password: string | null): Promise<void> {
    const change: SlotPasswordChange = {
      password,
      ...(needsCurrent && { current }),
    };
    setSending(true);
    setError(null);
    try {
      const response = (await callApi("PUT", `${path}/password`, {
        body: change,
      })) as SlotPasswordResponse | null;
      // The lobby has no room to restart, and so no answer.
      if (response?.needsRestart) setNeedsRestart(true);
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
        <PasswordForm
          text={`Nobody can then connect as ${name} without it. ${isOwn || !isAdmin ? "Enter it in your game" : "Tell it to them, as it isn't shown again. They enter it in their game"} where it asks for the password, in place of the room's. Games that are connected now stay connected.`}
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
                disabled={sending || !isReady}
                onClick={(): void => void send(null)}
              >
                Remove
              </Button>
            )
          }
          onSubmit={(password: string): void => void send(password)}
          isReady={isReady}
          onClose={onClose}
        >
          {needsCurrent ? (
            <PasswordInput
              label="Current password"
              description="Needed as this isn't the browser that added the game. The admin can help if it is forgotten."
              value={current}
              maxLength={ROOM_PASSWORD_MAX}
              autoComplete="off"
              data-autofocus
              disabled={sending}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setCurrent(event.currentTarget.value)
              }
            />
          ) : undefined}
        </PasswordForm>
      )}
    </Modal>
  );
}

/** Asks for the password of a slot or of the room, to open the hints. */
export function EnterPasswordModal({
  name,
  text,
  onEnter,
  onClose,
}: {
  name: string;
  /** Whose password it is. */
  text: string;
  onEnter: (password: string) => void;
  onClose: () => void;
}): ReactElement {
  return (
    <Modal opened onClose={onClose} title={`Open the hints of ${name}`}>
      <PasswordForm
        text={text}
        label="Password"
        button="Open"
        autoComplete="off"
        onSubmit={onEnter}
        onClose={onClose}
      />
    </Modal>
  );
}
