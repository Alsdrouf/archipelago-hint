"use client";

import type { EntryYaml, RoomPlayer } from "@api/contract";
import {
  Alert,
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { useMemo, useState, type ReactElement } from "react";

import { SettingsView } from "@/components/games/settings-view";
import { PartLoader } from "@/components/part-loader";
import { downloadYaml } from "@/lib/download";
import { readGameYaml, type GameSettings } from "@/lib/game-yaml";
import { useApi, type ApiData } from "@/lib/use-api";

const HEIGHT: string = "60vh";

/** In words, or as the file. */
type View = "form" | "yaml";

type PlayerSettingsProps = {
  roomId: string;
  player: RoomPlayer;
  onClose: () => void;
};

/** The settings that a player's game was made with. */
export function PlayerSettings({
  roomId,
  player: { name, game, settingsId },
  onClose,
}: PlayerSettingsProps): ReactElement {
  const { data, error }: ApiData<EntryYaml> = useApi<EntryYaml>(
    settingsId === null
      ? null
      : `/rooms/${roomId}/entries/${String(settingsId)}`,
  );
  const settings: GameSettings | null = useMemo(
    (): GameSettings | null => (data === null ? null : readGameYaml(data.yaml)),
    [data],
  );
  const [view, setView] = useState<View>("form");
  return (
    <Modal opened onClose={onClose} size="xl" title={`Settings of ${name}`}>
      <Stack>
        <Text size="sm" c="dimmed">
          What this {game} game was made with. It can&apos;t be changed anymore.
        </Text>
        {error !== null && <Alert color="red">{error}</Alert>}
        {data === null && error === null && <PartLoader />}
        {data !== null && (
          <>
            {settings !== null && (
              <SegmentedControl<View>
                size="xs"
                aria-label="How to show the settings"
                style={{ alignSelf: "flex-start" }}
                value={view}
                onChange={setView}
                data={[
                  { value: "form", label: "Form" },
                  { value: "yaml", label: "YAML" },
                ]}
              />
            )}
            <ScrollArea.Autosize mah={HEIGHT} type="auto" offsetScrollbars="y">
              {settings !== null && view === "form" ? (
                <SettingsView settings={settings} />
              ) : (
                <Code block>{data.yaml}</Code>
              )}
            </ScrollArea.Autosize>
            <Group justify="flex-end">
              <CopyButton value={data.yaml}>
                {({ copied, copy }): ReactElement => (
                  <Button variant="default" onClick={copy}>
                    {copied ? "Copied" : "Copy YAML"}
                  </Button>
                )}
              </CopyButton>
              <Button onClick={(): void => downloadYaml(name, data.yaml)}>
                Download YAML
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
