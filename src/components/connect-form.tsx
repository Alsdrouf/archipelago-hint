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
import type { UseFormReturnType } from "@mantine/form";
import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ReactElement,
} from "react";

import {
  ConnectError,
  DEFAULT_HOST,
  DEFAULT_PORT,
  splitAddress,
  type ConnectionDetails,
  type ServerAddress,
} from "@/lib/archipelago";
import {
  isRemembering,
  loadConnection,
  saveConnection,
  setRemembering,
  startAutoLogin,
  subscribeToRemembering,
  type SavedConnection,
} from "@/lib/saved-connection";

type ConnectFormProps = {
  form: UseFormReturnType<ConnectionDetails>;
  onConnect: (details: ConnectionDetails) => Promise<void>;
  connectionLost: boolean;
};

export function ConnectForm({
  form,
  onConnect,
  connectionLost,
}: ConnectFormProps): ReactElement {
  const [formError, setFormError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<boolean>(false);
  const remember: boolean = useSyncExternalStore(
    subscribeToRemembering,
    isRemembering,
    (): boolean => true,
  );

  const restore = useEffectEvent((): void => {
    const saved: SavedConnection | null = loadConnection();
    if (!saved) return;
    form.setValues(saved.details);
    if (startAutoLogin() && saved.autoLogin) {
      void handleSubmit(saved.details, true);
    }
  });
  // The server can't read the browser's storage, so this waits for the browser.
  useEffect((): void => restore(), []);

  async function handleSubmit(
    details: ConnectionDetails,
    isAutomatic: boolean = false,
  ): Promise<void> {
    if (connecting) return;

    setFormError(null);
    setConnecting(true);
    try {
      await onConnect(details);
      if (isRemembering()) saveConnection({ details, autoLogin: true });
    } catch (error: unknown) {
      if (isAutomatic) {
        const withoutPassword: ConnectionDetails = { ...details, password: "" };
        saveConnection({ details: withoutPassword, autoLogin: false });
        form.setValues(withoutPassword);
      }
      if (error instanceof ConnectError && error.field) {
        form.setFieldError(error.field, error.message);
      } else {
        setFormError(
          error instanceof ConnectError
            ? error.message
            : "Something went wrong while connecting.",
        );
      }
    } finally {
      setConnecting(false);
    }
  }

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
      <form
        noValidate
        onSubmit={form.onSubmit(
          (details: ConnectionDetails): void => void handleSubmit(details),
          (): void => setFormError(null),
        )}
      >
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
            description="Leave empty if the room has no password."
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
          {(formError !== null || connectionLost) && !connecting && (
            <Alert
              color="red"
              title={
                formError !== null ? "Connection failed" : "Connection lost"
              }
            >
              {formError ??
                "The server closed the connection. Connect again to continue."}
            </Alert>
          )}
          <Button type="submit" loading={connecting}>
            Connect
          </Button>
        </Stack>
      </form>
    </Paper>
  );
}
