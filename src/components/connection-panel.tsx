"use client";

import { Container, Grid, Stack, Title } from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import type { Client } from "archipelago.js";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { ConnectForm } from "@/components/connect-form";
import { RoomSummary } from "@/components/room-summary";
import { RoomTabs } from "@/components/room-tabs";
import { ServerFeedPanel } from "@/components/server-feed-panel";
import {
  connect,
  DEFAULT_HOST,
  DEFAULT_PORT,
  validate,
  type ConnectionDetails,
  type Session,
} from "@/lib/archipelago";

export function ConnectionPanel(): ReactElement {
  // Kept here rather than in the form, so the values survive a disconnect.
  const form: UseFormReturnType<ConnectionDetails> = useForm<ConnectionDetails>(
    {
      initialValues: {
        host: DEFAULT_HOST,
        port: DEFAULT_PORT,
        slot: "",
        password: "",
      },
      validate,
    },
  );
  const [session, setSession] = useState<Session | null>(null);
  const [connectionLost, setConnectionLost] = useState<boolean>(false);
  const clientRef = useRef<Client | null>(null);
  const mounted = useRef<boolean>(false);

  useEffect((): (() => void) => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      // Hot reloads re-run effects straight away, so only disconnect if this
      // component is still gone a moment later.
      setTimeout((): void => {
        if (mounted.current) return;
        const current: Client | null = clientRef.current;
        clientRef.current = null;
        current?.socket.disconnect();
      });
    };
  }, []);

  async function handleConnect(details: ConnectionDetails): Promise<void> {
    setConnectionLost(false);
    const next: Session = await connect(details);
    const connected: Client = next.client;
    if (!mounted.current) {
      connected.socket.disconnect();
      return;
    }

    clientRef.current = connected;
    connected.socket.on("disconnected", (): void => {
      // handleDisconnect clears the ref first, so this only sees dropped connections.
      if (clientRef.current !== connected) return;
      clientRef.current = null;
      setSession(null);
      setConnectionLost(true);
    });
    setSession(next);
  }

  function handleDisconnect(): void {
    clientRef.current = null;
    session?.client.socket.disconnect();
    setSession(null);
  }

  return (
    <Container size={session ? 1280 : 480} py={{ base: 64, sm: 80 }}>
      <Stack gap="lg">
        <Title order={1} size="h2">
          Archipelago Hint
        </Title>
        {session ? (
          <Grid>
            <Grid.Col span={{ base: 12, md: 4 }}>
              <RoomSummary
                client={session.client}
                server={session.server}
                onDisconnect={handleDisconnect}
              />
            </Grid.Col>
            <Grid.Col span={{ base: 12, md: 8 }}>
              <ServerFeedPanel client={session.client} feed={session.feed} />
            </Grid.Col>
            <Grid.Col span={12}>
              <RoomTabs client={session.client} />
            </Grid.Col>
          </Grid>
        ) : (
          <ConnectForm
            form={form}
            onConnect={handleConnect}
            connectionLost={connectionLost}
          />
        )}
      </Stack>
    </Container>
  );
}
