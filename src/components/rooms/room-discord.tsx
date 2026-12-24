"use client";

import type {
  DiscordChange,
  DiscordNews,
  DiscordResponse,
} from "@api/contract";
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  PasswordInput,
  Stack,
  Text,
} from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { callApi, errorMessage, ShownError } from "@/lib/api";
import { useUnsaved } from "@/lib/unsaved";
import { useApi, type ApiData } from "@/lib/use-api";

const NEWS: { value: DiscordNews; label: string }[] = [
  { value: "goals", label: "Someone reaches their goal" },
  { value: "hints", label: "New hints" },
  { value: "items", label: "Important items that are found" },
];

function DiscordForm({
  discord,
  onChange,
}: {
  discord: DiscordResponse;
  onChange: () => void;
}): ReactElement {
  const [webhook, setWebhook] = useState<string>("");
  const [news, setNews] = useState<string[]>(discord.news);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: () => Promise<unknown>): Promise<void> {
    setSending(true);
    setError(null);
    try {
      await action();
      setWebhook("");
      onChange();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }
  const save = (): Promise<unknown> => {
    const body: DiscordChange = {
      news: NEWS.flatMap(({ value }): DiscordNews[] =>
        news.includes(value) ? [value] : [],
      ),
      ...(webhook.trim() !== "" && { webhook: webhook.trim() }),
    };
    return callApi("PUT", "/discord", { body });
  };

  const canSave: boolean = discord.isConnected || webhook.trim() !== "";
  const isChanged: boolean =
    webhook.trim() !== "" ||
    news.length !== discord.news.length ||
    discord.news.some((one: DiscordNews): boolean => !news.includes(one));
  async function saveFirst(): Promise<void> {
    try {
      await save();
    } catch (failure: unknown) {
      throw new ShownError(`Discord: ${errorMessage(failure)}`, {
        cause: failure,
      });
    }
    setWebhook("");
    onChange();
  }
  useUnsaved(canSave && isChanged ? saveFirst : null);

  return (
    <Stack>
      <Text size="sm">
        {discord.isConnected
          ? "Connected. The channel gets a message when something happens in the room, whichever room is open."
          : "Tells a Discord channel what happens in the room. In Discord, open the channel's settings, then Integrations, Webhooks, and copy the address of a new one."}
      </Text>
      <PasswordInput
        label={discord.isConnected ? "Use another webhook" : "Webhook address"}
        description="Whoever has it can post in the channel, so it isn't shown again."
        placeholder="https://discord.com/api/webhooks/…"
        autoComplete="off"
        value={webhook}
        onChange={(event: ChangeEvent<HTMLInputElement>): void =>
          setWebhook(event.currentTarget.value)
        }
      />
      <Checkbox.Group label="Tell about" value={news} onChange={setNews}>
        <Stack gap="xs" mt="xs">
          {NEWS.map(({ value, label }): ReactElement => (
            <Checkbox key={value} value={value} label={label} />
          ))}
        </Stack>
      </Checkbox.Group>
      {error !== null && <Alert color="red">{error}</Alert>}
      <Group justify="flex-end">
        {discord.isConnected && (
          <Button
            variant="light"
            color="red"
            disabled={sending}
            onClick={(): void => void send(() => callApi("DELETE", "/discord"))}
          >
            Disconnect
          </Button>
        )}
        <Button
          loading={sending}
          disabled={!canSave}
          onClick={(): void => void send(save)}
        >
          {discord.isConnected ? "Save" : "Connect"}
        </Button>
      </Group>
    </Stack>
  );
}

/** Where to post what happens. It stays the same for every room. */
export function RoomDiscord(): ReactElement {
  const { data, error, reload }: ApiData<DiscordResponse> =
    useApi<DiscordResponse>("/discord");
  if (data === null) {
    return error === null ? (
      <Loader size="sm" aria-label="Loading" />
    ) : (
      <Alert color="red">{error}</Alert>
    );
  }
  return (
    <DiscordForm
      key={String(data.isConnected)}
      discord={data}
      onChange={reload}
    />
  );
}
