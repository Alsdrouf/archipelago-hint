"use client";

import { Button, Modal, Text } from "@mantine/core";
import { useState, type ReactElement } from "react";

import {
  NEW_PASSWORD,
  NEW_USERNAME,
  required,
} from "@/components/account-fields";
import { AccountForm, type AccountField } from "@/components/account-form";
import { Section } from "@/components/security/section";
import { useAccount } from "@/lib/account-store";
import { callApi } from "@/lib/api";

const CHANGE_FIELDS: readonly AccountField<"current" | "next" | "repeated">[] =
  [
    {
      name: "current",
      label: "Current password",
      autoComplete: "current-password",
      validate: required("Enter your current password."),
    },
    ...(NEW_PASSWORD as typeof CHANGE_FIELDS),
  ];

export function UsernameSection({
  username,
}: {
  username: string;
}): ReactElement {
  const [changing, setChanging] = useState<boolean>(false);
  return (
    <Section
      title="Username"
      text={`You are ${username}. Other players see this name.`}
      actions={
        <Button
          size="xs"
          variant="default"
          onClick={(): void => setChanging(true)}
        >
          Change username
        </Button>
      }
    >
      <Modal
        opened={changing}
        onClose={(): void => setChanging(false)}
        title="Change your username"
      >
        <AccountForm
          fields={[NEW_USERNAME]}
          submitLabel="Change username"
          onSubmit={async ({ username: name }): Promise<void> => {
            await callApi("PUT", "/account/username", {
              body: { username: name },
            });
            await useAccount.getState().refresh();
            setChanging(false);
          }}
        >
          <Text size="xs" c="dimmed">
            You also sign in with it. Someone else can then take the old one.
          </Text>
        </AccountForm>
      </Modal>
    </Section>
  );
}

export function PasswordSection({
  hasPassword,
  onChange,
}: {
  hasPassword: boolean;
  onChange: () => void;
}): ReactElement {
  const [changing, setChanging] = useState<boolean>(false);
  const [isChanged, setIsChanged] = useState<boolean>(false);
  const label: string = hasPassword ? "Change password" : "Set a password";

  function finish(): void {
    setChanging(false);
    setIsChanged(true);
    onChange();
  }

  return (
    <Section
      title="Password"
      text={
        hasPassword
          ? "Changing it signs you out in your other browsers."
          : "You have none yet. With one, you can also sign in with your username."
      }
      actions={
        <Button
          size="xs"
          variant="default"
          onClick={(): void => setChanging(true)}
        >
          {label}
        </Button>
      }
    >
      {isChanged && (
        <Text size="sm" c="green" role="status">
          Your new password is saved.
        </Text>
      )}
      <Modal
        opened={changing}
        onClose={(): void => setChanging(false)}
        title={label}
      >
        {hasPassword ? (
          <AccountForm
            fields={CHANGE_FIELDS}
            submitLabel={label}
            onSubmit={async ({ current, next }): Promise<void> => {
              await callApi("POST", "/auth/change-password", {
                body: {
                  currentPassword: current,
                  newPassword: next,
                  revokeOtherSessions: true,
                },
              });
              finish();
            }}
          />
        ) : (
          <AccountForm
            fields={NEW_PASSWORD}
            submitLabel={label}
            onSubmit={async ({ next }): Promise<void> => {
              await callApi("PUT", "/account/password", {
                body: { password: next },
              });
              finish();
            }}
          />
        )}
      </Modal>
    </Section>
  );
}
