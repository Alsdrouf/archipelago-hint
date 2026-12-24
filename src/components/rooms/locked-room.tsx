"use client";

import type { RoomUnlock } from "@api/contract";
import { Paper } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { PasswordForm } from "@/components/rooms/slot-password";
import { callApi, errorMessage } from "@/lib/api";
import { useRoomPassword } from "@/lib/room-password";

/** Asks for the room's password. The API says nothing about the room before that. */
export function LockedRoom({
  onUnlock,
}: {
  onUnlock: () => void;
}): ReactElement {
  const { remember } = useRoomPassword();
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function unlock(password: string): Promise<void> {
    setSending(true);
    setError(null);
    try {
      const body: RoomUnlock = { password };
      await callApi("POST", "/rooms/current/unlock", { body });
      remember(password);
      onUnlock();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Paper withBorder p="lg">
      <PasswordForm
        text="This room has a password. Enter it to see the room, or ask the admin for it."
        label="Password"
        button="Enter"
        error={error}
        sending={sending}
        autoComplete="off"
        onSubmit={(password: string): void => void unlock(password)}
      />
    </Paper>
  );
}
