"use client";

import {
  Button,
  Code,
  CopyButton,
  Group,
  ScrollArea,
  SegmentedControl,
  Stack,
} from "@mantine/core";
import { useMemo, useState, type ReactElement } from "react";

import { SettingsView } from "@/components/games/settings-view";
import { downloadYaml } from "@/lib/download";
import { readGameYaml, type GameSettings } from "@/lib/game-yaml";

const HEIGHT: string = "60vh";

/** In words, or as the file. */
type View = "form" | "yaml";

/** The settings of a player, to read, copy and download. */
export function YamlView({
  name,
  yaml,
}: {
  name: string;
  yaml: string;
}): ReactElement {
  const settings: GameSettings | null = useMemo(
    (): GameSettings | null => readGameYaml(yaml),
    [yaml],
  );
  const [view, setView] = useState<View>("form");
  return (
    <Stack>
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
          <Code block>{yaml}</Code>
        )}
      </ScrollArea.Autosize>
      <Group justify="flex-end">
        <CopyButton value={yaml}>
          {({ copied, copy }): ReactElement => (
            <Button variant="default" onClick={copy}>
              {copied ? "Copied" : "Copy YAML"}
            </Button>
          )}
        </CopyButton>
        <Button onClick={(): void => downloadYaml(name, yaml)}>
          Download YAML
        </Button>
      </Group>
    </Stack>
  );
}
