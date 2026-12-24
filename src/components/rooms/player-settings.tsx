"use client";

import type { EntryYaml, RoomPlayer } from "@api/contract";
import { Alert, Modal, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { YamlView } from "@/components/games/yaml-view";
import { PartLoader } from "@/components/part-loader";
import { useApi, type ApiData } from "@/lib/use-api";

export type SettingsOwner = Pick<RoomPlayer, "name" | "game" | "settingsId">;

type PlayerSettingsProps = {
  roomId: string;
  player: SettingsOwner;
  /** Whether the game isn't made yet. */
  isInLobby?: boolean;
  onClose: () => void;
};

/** The settings that a player's game is made with. */
export function PlayerSettings({
  roomId,
  player: { name, game, settingsId },
  isInLobby = false,
  onClose,
}: PlayerSettingsProps): ReactElement {
  const { data, error }: ApiData<EntryYaml> = useApi<EntryYaml>(
    settingsId === null
      ? null
      : `/rooms/${roomId}/entries/${String(settingsId)}`,
  );
  return (
    <Modal opened onClose={onClose} size="xl" title={`Settings of ${name}`}>
      <Stack>
        <Text size="sm" c="dimmed">
          {isInLobby
            ? `What this ${game} game will be made with. It can still change.`
            : `What this ${game} game was made with. It can't be changed anymore.`}
        </Text>
        {error !== null && <Alert color="red">{error}</Alert>}
        {data === null && error === null && <PartLoader />}
        {data !== null && <YamlView name={name} yaml={data.yaml} />}
      </Stack>
    </Modal>
  );
}
