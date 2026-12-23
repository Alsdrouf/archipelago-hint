"use client";

import { PASSKEY_NAME_MAX, type Passkey } from "@api/contract";
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { AccountForm, type AccountField } from "@/components/account-form";
import { ConfirmModal } from "@/components/confirm-modal";
import { Section } from "@/components/security/section";
import { callApi } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { addPasskey, canUsePasskeys } from "@/lib/passkeys";

const NAME: AccountField<"name"> = {
  name: "name",
  label: "Name",
  description: "To tell it apart later, such as “My phone”.",
  autoComplete: "off",
  validate: (value): string | null => {
    const { length } = value.trim();
    if (length === 0) return "Give it a name.";
    return length > PASSKEY_NAME_MAX
      ? `Use at most ${String(PASSKEY_NAME_MAX)} characters.`
      : null;
  },
};

type PasskeysSectionProps = {
  passkeys: Passkey[];
  username: string;
  onChange: () => void;
};

export function PasskeysSection({
  passkeys,
  username,
  onChange,
}: PasskeysSectionProps): ReactElement {
  const [adding, setAdding] = useState<boolean>(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const isPossible: boolean = canUsePasskeys();
  return (
    <Section
      title="Passkeys"
      text={
        isPossible
          ? "Sign in with your fingerprint, face or PIN instead of a password."
          : "Sign in with your fingerprint, face or PIN instead of a password. This browser can't use them here."
      }
      actions={
        <Button
          size="xs"
          disabled={!isPossible}
          onClick={(): void => setAdding(true)}
        >
          Add a passkey
        </Button>
      }
    >
      {passkeys.map((passkey: Passkey): ReactElement => (
        <Group key={passkey.id} justify="space-between" wrap="nowrap">
          <Stack gap={0} miw={0}>
            <Text style={{ overflowWrap: "anywhere" }}>{passkey.name}</Text>
            {passkey.createdAt !== null && (
              <Text size="xs" c="dimmed">
                Added {formatTime(passkey.createdAt)}
              </Text>
            )}
          </Stack>
          <Button
            size="xs"
            variant="default"
            aria-label={`Remove ${passkey.name}`}
            onClick={(): void => setRemoving(passkey)}
          >
            Remove
          </Button>
        </Group>
      ))}
      <Modal
        opened={adding}
        onClose={(): void => setAdding(false)}
        title="Add a passkey"
      >
        <AccountForm
          fields={[NAME]}
          submitLabel="Continue"
          onSubmit={async ({ name }): Promise<void> => {
            await addPasskey(name.trim(), username);
            onChange();
            setAdding(false);
          }}
        >
          <Text size="xs" c="dimmed">
            Your browser then asks where to keep it.
          </Text>
        </AccountForm>
      </Modal>
      {removing !== null && (
        <ConfirmModal
          confirmation={{
            title: `Remove ${removing.name}?`,
            text: "You can't sign in with it anymore. Your device may still list it until you delete it there too.",
            button: "Remove",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi(
              "DELETE",
              `/account/passkeys/${encodeURIComponent(removing.id)}`,
            );
            onChange();
          }}
          onClose={(): void => setRemoving(null)}
        />
      )}
    </Section>
  );
}
