"use client";

import type { ManagedUser, ResetPasswordResponse, Role } from "@api/contract";
import {
  Alert,
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  Stack,
  Text,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { callApi, errorMessage } from "@/lib/api";

export type UserAction =
  | { kind: "role"; user: ManagedUser; role: Role }
  | { kind: "block" | "unblock" | "reset" | "delete"; user: ManagedUser };

type Description = {
  title: string;
  text: string;
  button: string;
  isRisky: boolean;
};

const ROLE_RIGHTS: Record<Role, string> = {
  user: "Users can only manage their own account.",
  moderator:
    "Moderators will be able to create and manage rooms, once this site can host them.",
  admin:
    "Admins can manage every account, including yours. Only do this for someone you trust.",
};

function describe(action: UserAction): Description {
  const name: string = action.user.username;
  switch (action.kind) {
    case "role":
      return {
        title: `Make ${name} ${action.role === "admin" ? "an" : "a"} ${action.role}?`,
        text: ROLE_RIGHTS[action.role],
        button: "Change role",
        isRisky: action.role === "admin",
      };
    case "block":
      return {
        title: `Block ${name}?`,
        text: "They are signed out and can't sign in until you unblock them.",
        button: "Block",
        isRisky: true,
      };
    case "unblock":
      return {
        title: `Unblock ${name}?`,
        text: "They can sign in again with the same password.",
        button: "Unblock",
        isRisky: false,
      };
    case "reset":
      return {
        title: `Reset the password of ${name}?`,
        text: "They are signed out, and you get a new password to give them.",
        button: "Reset password",
        isRisky: false,
      };
    case "delete":
      return {
        title: `Delete ${name}?`,
        text: "This can't be undone. Someone else can then take the name. To only keep them out, block them instead.",
        button: "Delete",
        isRisky: true,
      };
  }
}

/** Returns the new password, if there is one. */
async function run(action: UserAction): Promise<string | null> {
  const path = `/users/${encodeURIComponent(action.user.id)}`;
  switch (action.kind) {
    case "role":
      await callApi("PATCH", path, { body: { role: action.role } });
      return null;
    case "block":
    case "unblock":
      await callApi("PATCH", path, {
        body: { blocked: action.kind === "block" },
      });
      return null;
    case "reset": {
      const { password } = (await callApi(
        "POST",
        `${path}/reset-password`,
      )) as ResetPasswordResponse;
      return password;
    }
    case "delete":
      await callApi("DELETE", path);
      return null;
  }
}

type UserActionModalProps = {
  action: UserAction;
  onClose: () => void;
  onDone: () => void;
};

/** Asks before changing someone's account. */
export function UserActionModal({
  action,
  onClose,
  onDone,
}: UserActionModalProps): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const { title, text, button, isRisky }: Description = describe(action);

  async function confirm(): Promise<void> {
    setSending(true);
    setError(null);
    try {
      const newPassword: string | null = await run(action);
      onDone();
      if (newPassword === null) onClose();
      else setPassword(newPassword);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      opened
      onClose={onClose}
      // The password can't be shown again, so a stray click must not hide it.
      closeOnClickOutside={password === null}
      title={
        password === null ? title : `New password of ${action.user.username}`
      }
    >
      {password === null ? (
        <Stack>
          <Text size="sm">{text}</Text>
          {error !== null && <Alert color="red">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button
              {...(isRisky && { color: "red" })}
              loading={sending}
              onClick={(): void => void confirm()}
            >
              {button}
            </Button>
          </Group>
        </Stack>
      ) : (
        <Stack>
          <Group>
            <Code fz="md">{password}</Code>
            <CopyButton value={password}>
              {({ copied, copy }): ReactElement => (
                <Button size="compact-sm" variant="default" onClick={copy}>
                  {copied ? "Copied" : "Copy"}
                </Button>
              )}
            </CopyButton>
          </Group>
          <Text size="sm">
            It is only shown now. Ask them to change it after signing in.
          </Text>
          <Group justify="flex-end">
            <Button onClick={onClose}>Done</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
