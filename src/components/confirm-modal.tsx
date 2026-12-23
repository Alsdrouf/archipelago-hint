"use client";

import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState, type ReactElement, type ReactNode } from "react";

import { errorMessage } from "@/lib/api";

export type Confirmation = {
  title: string;
  text: string;
  button: string;
  isRisky: boolean;
};

type ConfirmModalProps = {
  confirmation: Confirmation;
  /** More to know or fill in. */
  children?: ReactNode;
  /** Throws when it fails. The message is then shown. */
  onConfirm: () => Promise<void>;
  /** Also after it is done. */
  onClose: (isDone: boolean) => void;
};

/** Asks before doing something, and closes once it is done. */
export function ConfirmModal({
  confirmation: { title, text, button, isRisky },
  children,
  onConfirm,
  onClose,
}: ConfirmModalProps): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    setSending(true);
    setError(null);
    try {
      await onConfirm();
      onClose(true);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setSending(false);
    }
  }

  return (
    <Modal opened onClose={(): void => onClose(false)} title={title}>
      <Stack>
        <Text size="sm">{text}</Text>
        {children}
        {error !== null && (
          <Alert color="red" style={{ overflowWrap: "anywhere" }}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button
            variant="default"
            onClick={(): void => onClose(false)}
            disabled={sending}
          >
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
    </Modal>
  );
}
