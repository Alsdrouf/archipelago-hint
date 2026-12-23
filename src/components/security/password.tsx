"use client";

import { Button, Modal, Text } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { NEW_PASSWORD, required } from "@/components/account-fields";
import { AccountForm, type AccountField } from "@/components/account-form";
import { Section } from "@/components/security/section";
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

export function PasswordSection(): ReactElement {
  const [changing, setChanging] = useState<boolean>(false);
  const [isChanged, setIsChanged] = useState<boolean>(false);
  return (
    <Section
      title="Password"
      text="Changing it signs you out in your other browsers."
      actions={
        <Button
          size="xs"
          variant="default"
          onClick={(): void => setChanging(true)}
        >
          Change password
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
        title="Change password"
      >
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
            setChanging(false);
            setIsChanged(true);
          }}
        />
      </Modal>
    </Section>
  );
}
