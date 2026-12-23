"use client";

import type { SignInProvider } from "@api/contract";
import { Alert, Button, Group, Text } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { Section } from "@/components/security/section";
import { callApi, errorMessage } from "@/lib/api";
import { connectProvider, PROVIDER_NAMES } from "@/lib/providers";

type ProvidersSectionProps = {
  /** Those that this website offers. */
  offered: SignInProvider[];
  connected: SignInProvider[];
  onChange: () => void;
};

export function ProvidersSection({
  offered,
  connected,
  onChange,
}: ProvidersSectionProps): ReactElement {
  const [leaving, setLeaving] = useState<SignInProvider | null>(null);
  const [removing, setRemoving] = useState<SignInProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(provider: SignInProvider): Promise<void> {
    setLeaving(provider);
    setError(null);
    try {
      await connectProvider(provider);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setLeaving(null);
    }
  }

  return (
    <Section
      title="Connected accounts"
      text="Sign in with these instead of a password. This website only learns who you are there, not your email address."
    >
      {[...new Set([...offered, ...connected])].map(
        (provider: SignInProvider): ReactElement => {
          const name: string = PROVIDER_NAMES[provider];
          return (
            <Group key={provider} justify="space-between">
              <Text>{name}</Text>
              {connected.includes(provider) ? (
                <Button
                  size="xs"
                  variant="default"
                  aria-label={`Disconnect ${name}`}
                  onClick={(): void => setRemoving(provider)}
                >
                  Disconnect
                </Button>
              ) : (
                <Button
                  size="xs"
                  aria-label={`Connect ${name}`}
                  loading={leaving === provider}
                  onClick={(): void => void connect(provider)}
                >
                  Connect
                </Button>
              )}
            </Group>
          );
        },
      )}
      {error !== null && <Alert color="red">{error}</Alert>}
      {removing !== null && (
        <ConfirmModal
          confirmation={{
            title: `Disconnect ${PROVIDER_NAMES[removing]}?`,
            text: "You can't sign in with it anymore, until you connect it again.",
            button: "Disconnect",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `/account/providers/${removing}`);
            onChange();
          }}
          onClose={(): void => setRemoving(null)}
        />
      )}
    </Section>
  );
}
