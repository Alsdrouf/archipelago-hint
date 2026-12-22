"use client";

import {
  YAML_MAX,
  type EntryYaml,
  type GameChoice,
  type LobbyEntry,
} from "@api/contract";
import {
  Alert,
  Button,
  FileButton,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
  type ComboboxItem,
} from "@mantine/core";
import {
  useEffect,
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { callApi, errorMessage } from "@/lib/api";
import { useApi, type ApiData } from "@/lib/use-api";

type EntryModalProps = {
  roomId: string;
  /** Null to add a new one. */
  entry: LobbyEntry | null;
  /** The player's name to start with. */
  username: string;
  onClose: () => void;
  onDone: () => void;
};

/** What Archipelago keeps of a name. */
const NAME_MAX = 16;

/** Quoted, as a name such as 123 or "yes" isn't text in YAML otherwise. */
function withName(yaml: string, name: string): string {
  const line = `name: ${JSON.stringify(name.slice(0, NAME_MAX))}`;
  return yaml.replace(/^name:.*$/m, (): string => line);
}

/** Adds or changes the settings for one game, as YAML. */
export function EntryModal({
  roomId,
  entry,
  username,
  onClose,
  onDone,
}: EntryModalProps): ReactElement {
  const { data: games, error: gamesError }: ApiData<GameChoice[]> =
    useApi<GameChoice[]>("/games");
  const [yaml, setYaml] = useState<string>("");
  const [game, setGame] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(entry !== null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/rooms/${roomId}/entries`;
  const entryId: number | undefined = entry?.id;

  useEffect((): (() => void) | undefined => {
    if (entryId === undefined) return undefined;
    const controller: AbortController = new AbortController();
    callApi("GET", `${path}/${String(entryId)}`, {
      signal: controller.signal,
    }).then(
      (answer: unknown): void => {
        setYaml((answer as EntryYaml).yaml);
        setLoading(false);
      },
      (failure: unknown): void => {
        if (controller.signal.aborted) return;
        setError(errorMessage(failure));
        setLoading(false);
      },
    );
    return (): void => controller.abort();
  }, [path, entryId]);

  async function startFrom(name: string | null): Promise<void> {
    setGame(name);
    if (name === null) return;
    setLoading(true);
    setError(null);
    try {
      const template = (await callApi(
        "GET",
        `/games/template?name=${encodeURIComponent(name)}`,
      )) as EntryYaml;
      setYaml(withName(template.yaml, username));
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  async function open(file: File | null): Promise<void> {
    if (file === null) return;
    // Characters take up to four bytes.
    if (file.size > YAML_MAX * 4) {
      setError("This file is too large.");
      return;
    }
    setYaml(await file.text());
    setGame(null);
    setError(null);
  }

  async function save(): Promise<void> {
    if (yaml.trim() === "" || sending) return;
    if (yaml.length > YAML_MAX) {
      setError("These settings are too long.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      await callApi(
        entry === null ? "POST" : "PUT",
        entry === null ? path : `${path}/${String(entry.id)}`,
        { body: { yaml } },
      );
      onDone();
      onClose();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setSending(false);
    }
  }

  return (
    <Modal
      opened
      onClose={onClose}
      size="xl"
      // A stray click must not throw away what was typed.
      closeOnClickOutside={false}
      title={entry === null ? "Add a game" : `Settings of ${entry.name}`}
    >
      <form
        onSubmit={(event: SubmitEvent<HTMLFormElement>): void => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          <Text size="sm" c="dimmed">
            Choose a game to start from its usual settings, or open the YAML
            file that you already have. The &quot;name&quot; in there is the one
            to connect with.
          </Text>
          <Group align="flex-end" gap="sm">
            <Select
              flex={1}
              miw={200}
              label="Game"
              placeholder={games === null ? "Loading games" : "Choose a game"}
              searchable
              nothingFoundMessage="This website doesn't have it."
              data={(games ?? []).map(
                ({ name, isAvailable }: GameChoice): ComboboxItem => ({
                  value: name,
                  label: isAvailable ? name : `${name} (not available yet)`,
                  disabled: !isAvailable,
                }),
              )}
              value={game}
              disabled={sending}
              onChange={(name: string | null): void => void startFrom(name)}
            />
            <FileButton
              accept=".yaml,.yml,.txt"
              onChange={(file: File | null): void => void open(file)}
            >
              {(props: { onClick: () => void }): ReactElement => (
                <Button {...props} variant="default" disabled={sending}>
                  Open a file
                </Button>
              )}
            </FileButton>
          </Group>
          <Textarea
            label="Settings"
            value={yaml}
            disabled={loading || sending}
            autosize
            minRows={10}
            maxRows={22}
            spellCheck={false}
            autoCapitalize="none"
            styles={{
              input: {
                fontFamily: "var(--mantine-font-family-monospace)",
                fontSize: "var(--mantine-font-size-xs)",
                whiteSpace: "pre",
                overflowX: "auto",
              },
            }}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>): void =>
              setYaml(event.currentTarget.value)
            }
          />
          {(error ?? gamesError) !== null && (
            <Alert
              color="red"
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {error ?? gamesError}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={sending}
              disabled={loading || yaml.trim() === ""}
            >
              Check and save
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
