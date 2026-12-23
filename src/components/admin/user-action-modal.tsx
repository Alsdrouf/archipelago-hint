"use client";

import type { ManagedUser, ResetPasswordResponse, Role } from "@api/contract";
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { ConfirmModal, type Confirmation } from "@/components/confirm-modal";
import { CopyText } from "@/components/copy-text";
import { callApi } from "@/lib/api";

export type UserAction =
  | { kind: "role"; user: ManagedUser; role: Role }
  | {
      kind: "block" | "unblock" | "reset" | "two-factor" | "delete";
      user: ManagedUser;
    };

const ROLE_RIGHTS: Record<Role, string> = {
  user: "Users can only manage their own account.",
  moderator:
    "Moderators can host games, and manage their own rooms and those an admin gives them.",
  admin:
    "Admins can manage every account, including yours. Only do this for someone you trust.",
};

function describe(action: UserAction): Confirmation {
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
        text: "They can sign in again as before.",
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
    case "two-factor":
      return {
        title: `Turn off two-step sign-in for ${name}?`,
        text: "Their password alone is then enough. Only do this when you are sure that it is them asking.",
        button: "Turn off",
        isRisky: true,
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
    case "two-factor":
      await callApi("DELETE", `${path}/two-factor`);
      return null;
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
  const [password, setPassword] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    const newPassword: string | null = await run(action);
    onDone();
    setPassword(newPassword);
  }

  if (password === null) {
    return (
      <ConfirmModal
        confirmation={describe(action)}
        onConfirm={confirm}
        // The new password still has to be shown.
        onClose={(isDone: boolean): void => {
          if (!isDone || action.kind !== "reset") onClose();
        }}
      />
    );
  }
  return (
    <Modal
      opened
      onClose={onClose}
      // The password can't be shown again, so a stray click must not hide it.
      closeOnClickOutside={false}
      title={`New password of ${action.user.username}`}
    >
      <Stack>
        <CopyText value={password} />
        <Text size="sm">
          It is only shown now. Ask them to change it after signing in.
        </Text>
        <Group justify="flex-end">
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
