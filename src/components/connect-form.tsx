"use client";

import {
  Alert,
  Button,
  Checkbox,
  Grid,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  useSyncExternalStore,
  type ChangeEvent,
  type ReactElement,
} from "react";

import {
  useConnection,
  type Connection,
} from "@/components/connection-provider";
import {
  isRemembering,
  setRemembering,
  subscribeToRemembering,
} from "@/lib/saved-connection";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  splitAddress,
  type ServerAddress,
} from "@/lib/server-address";
import { clearSessionError, useSession } from "@/lib/session-store";

export function ConnectForm(): ReactElement {
  const { form, connect }: Connection = useConnection();
  const { session, isConnecting, error } = useSession();
  // Still true while the room opens.
  const connecting: boolean = isConnecting || session !== null;
  const remember: boolean = useSyncExternalStore(
    subscribeToRemembering,
    isRemembering,
    (): boolean => true,
  );

  function handleHostChange(event: ChangeEvent<HTMLInputElement>): void {
    const { host, port }: ServerAddress = splitAddress(
      event.currentTarget.value,
    );
    form.setFieldValue("host", host);
    if (port !== undefined) form.setFieldValue("port", port);
  }

  function handleRememberChange(event: ChangeEvent<HTMLInputElement>): void {
    setRemembering(event.currentTarget.checked);
  }

  return (
    <Paper withBorder p="lg">
      <form noValidate onSubmit={form.onSubmit(connect, clearSessionError)}>
        <Stack>
          <div>
            <Title order={2} size="h4">
              Connect to a room
            </Title>
            <Text size="sm" c="dimmed">
              Your room page shows the server address and port.
            </Text>
          </div>
          <Grid gap="sm">
            <Grid.Col span={8}>
              <TextInput
                {...form.getInputProps("host")}
                id="host"
                label="Server"
                placeholder={DEFAULT_HOST}
                onChange={handleHostChange}
                disabled={connecting}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
              />
            </Grid.Col>
            <Grid.Col span={4}>
              <TextInput
                {...form.getInputProps("port")}
                id="port"
                label="Port"
                placeholder={DEFAULT_PORT}
                disabled={connecting}
                inputMode="numeric"
                autoComplete="off"
              />
            </Grid.Col>
          </Grid>
          <TextInput
            {...form.getInputProps("slot")}
            id="slot"
            label="Slot name"
            disabled={connecting}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <PasswordInput
            {...form.getInputProps("password")}
            id="password"
            label="Password"
            description="The room's password, or your own if you set one. Leave empty if there is none."
            disabled={connecting}
            autoComplete="off"
          />
          <Checkbox
            label="Remember me and log in automatically"
            description="Saved in this browser only, with the password unencrypted. Untick it on a shared computer."
            checked={remember}
            onChange={handleRememberChange}
            disabled={connecting}
          />
          {error !== null && !connecting && (
            <Alert color="red" title={error.title}>
              {error.message}
            </Alert>
          )}
          <Button
            // A new one each time. This page is hidden while the room is open, and
            // the fading spinner of a button that was hidden can stay forever.
            key={String(connecting)}
            type="submit"
            loading={connecting}
          >
            Connect
          </Button>
        </Stack>
      </form>
    </Paper>
  );
}
