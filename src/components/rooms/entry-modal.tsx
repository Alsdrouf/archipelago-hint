"use client";

import {
  ROOM_PASSWORD_MAX,
  SLOT_PASSWORD_MIN,
  YAML_MAX,
  type EntryChange,
  type EntryYaml,
  type GameChoice,
  type LobbyEntry,
} from "@api/contract";
import {
  Alert,
  Button,
  Checkbox,
  FileButton,
  Group,
  Modal,
  PasswordInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  type ComboboxItem,
} from "@mantine/core";
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { GameForm } from "@/components/games/game-form";
import { callApi, errorMessage } from "@/lib/api";
import { downloadYaml } from "@/lib/download";
import {
  newGameYaml,
  readGameYaml,
  withPlayerName,
  type GameSettings,
} from "@/lib/game-yaml";
import { useApi, type ApiData } from "@/lib/use-api";

type EntryModalProps = {
  roomId: string;
  /** Whether players can protect their slot. The admin always can. */
  slotPasswords: boolean;
  isAdmin: boolean;
  /** Null to add a new one. */
  entry: LobbyEntry | null;
  /** The player's name to start with. */
  playerName: string;
  onClose: () => void;
  onDone: () => void;
};

/** How the settings are shown. */
type View = "form" | "yaml";

function describeChoice({
  name,
  isAvailable,
  needsRom,
}: GameChoice): ComboboxItem {
  const missing: string = needsRom ? "needs a ROM" : "not available";
  return {
    value: name,
    label: isAvailable ? name : `${name} (${missing})`,
    disabled: !isAvailable,
  };
}

/** Adds or changes the settings for one game, with a form or as YAML. */
export function EntryModal({
  roomId,
  slotPasswords,
  isAdmin,
  entry,
  playerName,
  onClose,
  onDone,
}: EntryModalProps): ReactElement {
  const { data: games, error: gamesError }: ApiData<GameChoice[]> =
    useApi<GameChoice[]>("/games");
  const [yaml, setYaml] = useState<string>("");
  const [view, setView] = useState<View>("form");
  const settings: GameSettings | null = useMemo(
    (): GameSettings | null => readGameYaml(yaml),
    [yaml],
  );
  // One that this website doesn't have has no form.
  const game: string | null =
    games?.find(({ name }: GameChoice): boolean => name === settings?.game)
      ?.name ?? null;
  const [loading, setLoading] = useState<boolean>(entry !== null);
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string>("");
  const [isRemoving, setIsRemoving] = useState<boolean>(false);
  const canSetPassword: boolean = slotPasswords || isAdmin;
  const hasPassword: boolean = entry?.hasPassword ?? false;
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

  function startFrom(name: string | null): void {
    if (name === null) return;
    setYaml(newGameYaml(name, settings?.name || playerName));
    setError(null);
  }

  /** The settings with every option, and an explanation of each. */
  async function openTemplate(name: string): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const template = (await callApi(
        "GET",
        `/games/template?name=${encodeURIComponent(name)}`,
      )) as EntryYaml;
      setYaml(withPlayerName(template.yaml, settings?.name || playerName));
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
    // Archipelago starts its own files with an invisible mark.
    setYaml((await file.text()).replace(/^\uFEFF/, ""));
    setError(null);
  }

  async function save(): Promise<void> {
    if (yaml.trim() === "" || sending) return;
    if (yaml.length > YAML_MAX) {
      setError("These settings are too long.");
      return;
    }
    if (settings?.name === "") {
      setError("Enter a player name.");
      return;
    }
    if (
      canSetPassword &&
      password !== "" &&
      password.length < SLOT_PASSWORD_MIN
    ) {
      setError(
        `The password needs at least ${String(SLOT_PASSWORD_MIN)} characters.`,
      );
      return;
    }
    const change: EntryChange = {
      yaml,
      ...(canSetPassword && password !== "" && { password }),
      ...(canSetPassword && isRemoving && { password: null }),
    };
    setSending(true);
    setError(null);
    try {
      await callApi(
        entry === null ? "POST" : "PUT",
        entry === null ? path : `${path}/${String(entry.id)}`,
        { body: change },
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
            Choose a game, or open the YAML file that you already have.
          </Text>
          <Group align="flex-end" gap="sm">
            <Select
              flex={1}
              miw={200}
              label="Game"
              placeholder={games === null ? "Loading games" : "Choose a game"}
              searchable
              nothingFoundMessage="This website doesn't have it."
              data={(games ?? []).map(describeChoice)}
              value={game}
              disabled={sending}
              onChange={startFrom}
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
          {yaml !== "" && (
            <Group justify="space-between">
              <SegmentedControl<View>
                size="xs"
                aria-label="How to change the settings"
                value={view}
                onChange={setView}
                data={[
                  { value: "form", label: "Form" },
                  { value: "yaml", label: "YAML" },
                ]}
              />
              {view === "yaml" && game !== null && (
                <Button
                  size="compact-sm"
                  variant="subtle"
                  disabled={loading || sending}
                  onClick={(): void => void openTemplate(game)}
                >
                  Start over with every option
                </Button>
              )}
            </Group>
          )}
          {yaml !== "" &&
            games !== null &&
            view === "form" &&
            (settings !== null && game !== null ? (
              <GameForm
                key={game}
                yaml={yaml}
                settings={settings}
                onChange={setYaml}
              />
            ) : (
              <Text size="sm" c="dimmed">
                {/* It says what is wrong when it is checked. */}
                The form can&apos;t show these settings, such as several games
                in one file. You can still save them, or change the YAML.
              </Text>
            ))}
          {view === "yaml" && (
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
          )}
          {canSetPassword && yaml !== "" && (
            <Stack gap="xs">
              <PasswordInput
                label={
                  hasPassword
                    ? "New password"
                    : isAdmin
                      ? "Password for this slot"
                      : "Password for your slot"
                }
                description={
                  hasPassword
                    ? "Leave it empty to keep the one there is."
                    : `${isAdmin ? "So that nobody else can connect as this player. They enter it in their game" : "So that nobody else can connect as you. Enter it in your game"} in place of the room's password. At least ${String(SLOT_PASSWORD_MIN)} characters, or leave it empty for none.`
                }
                value={password}
                maxLength={ROOM_PASSWORD_MAX}
                autoComplete="new-password"
                disabled={sending || isRemoving}
                onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                  setPassword(event.currentTarget.value)
                }
              />
              {hasPassword && (
                <Checkbox
                  label="Remove the password"
                  checked={isRemoving}
                  disabled={sending}
                  onChange={(event: ChangeEvent<HTMLInputElement>): void => {
                    setIsRemoving(event.currentTarget.checked);
                    setPassword("");
                  }}
                />
              )}
            </Stack>
          )}
          {(error ?? gamesError) !== null && (
            <Alert
              color="red"
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {error ?? gamesError}
            </Alert>
          )}
          <Group justify="flex-end">
            {yaml.trim() !== "" && (
              <Button
                variant="default"
                mr="auto"
                disabled={loading}
                onClick={(): void =>
                  downloadYaml(settings?.name ?? entry?.name ?? "", yaml)
                }
              >
                Download YAML
              </Button>
            )}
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
