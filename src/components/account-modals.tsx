"use client";

import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
} from "@api/contract";
import { Modal, Tabs, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { AccountForm, type AccountField } from "@/components/account-form";
import { useAccount } from "@/lib/account-store";
import { callApi } from "@/lib/api";

type ModalProps = { opened: boolean; onClose: () => void };

const required =
  (message: string): ((value: string) => string | null) =>
  (value: string): string | null =>
    value === "" ? message : null;

function checkNewPassword(value: string): string | null {
  if (value.length < PASSWORD_MIN) {
    return `Use at least ${String(PASSWORD_MIN)} characters.`;
  }
  return value.length > PASSWORD_MAX
    ? `Use at most ${String(PASSWORD_MAX)} characters.`
    : null;
}

function checkNewUsername(value: string): string | null {
  if (value.length < USERNAME_MIN || value.length > USERNAME_MAX) {
    return `Use ${String(USERNAME_MIN)} to ${String(USERNAME_MAX)} characters.`;
  }
  return /^[\w.-]+$/.test(value)
    ? null
    : "Use only letters without accents, digits, and _ . -";
}

type Credentials = "username" | "password";

const SIGN_IN_FIELDS: readonly AccountField<Credentials>[] = [
  {
    name: "username",
    label: "Username",
    autoComplete: "username",
    validate: required("Enter your username."),
  },
  {
    name: "password",
    label: "Password",
    autoComplete: "current-password",
    validate: required("Enter your password."),
  },
];

const SIGN_UP_FIELDS: readonly AccountField<Credentials | "repeated">[] = [
  {
    name: "username",
    label: "Username",
    description: "Other players see this name.",
    autoComplete: "username",
    validate: checkNewUsername,
  },
  {
    name: "password",
    label: "Password",
    description: `At least ${String(PASSWORD_MIN)} characters.`,
    autoComplete: "new-password",
    validate: checkNewPassword,
  },
  {
    name: "repeated",
    label: "Repeat the password",
    autoComplete: "new-password",
    validate: (value, { password }): string | null =>
      value === password ? null : "The passwords are different.",
  },
];

const CHANGE_FIELDS: readonly AccountField<"current" | "next" | "repeated">[] =
  [
    {
      name: "current",
      label: "Current password",
      autoComplete: "current-password",
      validate: required("Enter your current password."),
    },
    {
      name: "next",
      label: "New password",
      description: `At least ${String(PASSWORD_MIN)} characters.`,
      autoComplete: "new-password",
      validate: checkNewPassword,
    },
    {
      name: "repeated",
      label: "Repeat the new password",
      autoComplete: "new-password",
      validate: (value, { next }): string | null =>
        value === next ? null : "The passwords are different.",
    },
  ];

export function SignInModal({ opened, onClose }: ModalProps): ReactElement {
  async function enter(
    path: "/auth/sign-in/username" | "/auth/sign-up/email",
    { username, password }: Record<Credentials, string>,
  ): Promise<void> {
    await callApi("POST", path, { body: { username, password } });
    await useAccount.getState().refresh();
    onClose();
  }

  return (
    <Modal opened={opened} onClose={onClose} title="Your account">
      <Tabs defaultValue="in" keepMounted={false}>
        <Tabs.List grow mb="md">
          <Tabs.Tab value="in">Sign in</Tabs.Tab>
          <Tabs.Tab value="up">Create an account</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="in">
          <AccountForm
            fields={SIGN_IN_FIELDS}
            submitLabel="Sign in"
            onSubmit={(values): Promise<void> =>
              enter("/auth/sign-in/username", values)
            }
          >
            <Text size="xs" c="dimmed">
              Forgot your password? Ask an admin of this site to reset it.
            </Text>
          </AccountForm>
        </Tabs.Panel>
        <Tabs.Panel value="up">
          <AccountForm
            fields={SIGN_UP_FIELDS}
            submitLabel="Create account"
            onSubmit={(values): Promise<void> =>
              enter("/auth/sign-up/email", values)
            }
          />
        </Tabs.Panel>
      </Tabs>
    </Modal>
  );
}

export function ChangePasswordModal({
  opened,
  onClose,
}: ModalProps): ReactElement {
  return (
    <Modal opened={opened} onClose={onClose} title="Change your password">
      <AccountForm
        fields={CHANGE_FIELDS}
        submitLabel="Change password"
        onSubmit={async ({ current, next }): Promise<void> => {
          await callApi("POST", "/auth/change-password", {
            body: {
              currentPassword: current,
              newPassword: next,
              revokeOtherSessions: true,
            },
          });
          onClose();
        }}
      >
        <Text size="xs" c="dimmed">
          This signs you out in your other browsers.
        </Text>
      </AccountForm>
    </Modal>
  );
}
