"use client";

import type {
  Apworld,
  CurrentRoomResponse,
  LobbyEntry,
  RoomDetails,
  RoomFile,
  RoomPlayer,
} from "@api/contract";
import {
  Anchor,
  Button,
  Loader,
  Popover,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import dynamic from "next/dynamic";
import { useState, type ReactElement, type ReactNode } from "react";

import classes from "@/components/feed-line.module.css";
import { NoLoader } from "@/components/part-loader";
import { RoomFiles } from "@/components/rooms/room-files";
import type { SettingsOwner } from "@/components/rooms/player-settings";
import { formatBytes } from "@/lib/format";
import { useSite } from "@/lib/site-store";
import { useApi, type ApiData } from "@/lib/use-api";

const PlayerSettings = dynamic(
  () =>
    import("@/components/rooms/player-settings").then(
      ({ PlayerSettings }) => PlayerSettings,
    ),
  { loading: NoLoader },
);

const WIDTH: number = 340;

type PlayerFilesProps = {
  roomId: string;
  slot: number;
  name: string;
  game: string;
  /** Its settings in the lobby, before there is a game. */
  entryId?: number;
  /** The name, as the list shows it. */
  children: ReactNode;
};

type ShownSettings = { player: SettingsOwner; isInLobby: boolean };

/** An added game's file, unless it is one of Archipelago's own games. */
function findApworld(
  apworlds: readonly Apworld[],
  game: string,
): Apworld | undefined {
  // A file with several games has all of their names.
  return apworlds.find(
    (apworld: Apworld): boolean =>
      apworld.state === "approved" &&
      `, ${apworld.game ?? ""}, `.includes(`, ${game}, `),
  );
}

function ApworldFile({ apworld }: { apworld: Apworld }): ReactElement {
  const { id, fileName, version, size } = apworld;
  return (
    <div>
      <Text size="sm" fw={600}>
        Added game
      </Text>
      <Text size="sm" style={{ overflowWrap: "anywhere" }}>
        <Anchor href={`/api/apworlds/${id}/file`} download={fileName} inherit>
          {fileName}
        </Anchor>{" "}
        <Text span size="xs" c="dimmed">
          {version !== null && `Version ${version}, `}
          {formatBytes(size)}
        </Text>
      </Text>
      <Text size="xs" c="dimmed">
        Archipelago needs it on your computer to play this game. Open it there
        to install it.
      </Text>
    </div>
  );
}

function Files({
  roomId,
  slot,
  game,
  entryId,
  onShowSettings,
}: Omit<PlayerFilesProps, "name" | "children"> & {
  onShowSettings: (shown: ShownSettings) => void;
}): ReactElement {
  const { isAdmin } = useSite();
  const room: ApiData<CurrentRoomResponse> =
    useApi<CurrentRoomResponse>("/rooms/current");
  const apworlds: ApiData<Apworld[]> = useApi<Apworld[]>("/apworlds");
  const error: string | null = room.error ?? apworlds.error;
  if (error !== null) {
    return (
      <Text size="sm" c="red">
        {error}
      </Text>
    );
  }
  if (room.data === null || apworlds.data === null) {
    return <Loader size="sm" aria-label="Loading files" />;
  }

  if (room.data.isLocked) {
    return (
      <Text size="sm">
        Enter the room&apos;s password on the &quot;Room&quot; page to see them.
      </Text>
    );
  }
  const details: RoomDetails | null = room.data.room;
  if (details?.id !== roomId) {
    return (
      <Text size="sm">This room&apos;s files aren&apos;t here anymore.</Text>
    );
  }
  const player: RoomPlayer | undefined = details.players.find(
    (one: RoomPlayer): boolean => one.slot === slot,
  );
  const files: RoomFile[] = player?.files ?? [];
  const isInLobby: boolean = details.lobby !== null;
  const entry: LobbyEntry | undefined = details.lobby?.entries.find(
    ({ id }: LobbyEntry): boolean => id === entryId,
  );
  // Others can't read them before the game is made, nor after it.
  const canRead: boolean = entry !== undefined && (entry.isOwn || isAdmin);
  const settingsId: number | null = canRead
    ? (entry?.id ?? null)
    : (player?.settingsId ?? null);
  const apworld: Apworld | undefined = findApworld(apworlds.data, game);
  return (
    <>
      {files.length > 0 ? (
        <div>
          <Text size="sm" fw={600}>
            {files.length === 1 ? "File to play with" : "Files to play with"}
          </Text>
          <RoomFiles roomId={roomId} files={files} />
        </div>
      ) : (
        <Text size="sm">
          {isInLobby
            ? "The game isn't made yet. If this one needs a file to play with, it will be here afterwards."
            : "This game needs no file from the room."}
        </Text>
      )}
      {apworld && <ApworldFile apworld={apworld} />}
      {settingsId !== null && (
        <Button
          size="compact-sm"
          variant="default"
          onClick={(): void =>
            onShowSettings({
              player: {
                name: (entry ?? player)?.name ?? "",
                game: (entry ?? player)?.game ?? game,
                settingsId,
              },
              isInLobby,
            })
          }
        >
          View settings (YAML)
        </Button>
      )}
    </>
  );
}

/** A player's name that opens what they need to play, in a room of this website. */
export function PlayerFiles({
  name,
  children,
  ...player
}: PlayerFilesProps): ReactElement {
  const [opened, setOpened] = useState<boolean>(false);
  /** Not in the pop-up, as that closes with a click anywhere else. */
  const [shown, setShown] = useState<ShownSettings | null>(null);
  return (
    <>
      <Popover
        opened={opened}
        onChange={setOpened}
        width={WIDTH}
        position="bottom-start"
        withArrow
        shadow="md"
        trapFocus
        returnFocus
      >
        <Popover.Target>
          <UnstyledButton
            aria-label={`Files of ${name}`}
            title={`Files of ${name}`}
            fz="inherit"
            lh="inherit"
            className={classes.link}
            onClick={(): void => setOpened(!opened)}
          >
            {children}
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown aria-label={`Files of ${name}`}>
          {/* Loaded when it opens, as an older version can be replaced meanwhile. */}
          {opened && (
            <Stack gap="sm">
              <Files
                {...player}
                onShowSettings={(settings: ShownSettings): void => {
                  setOpened(false);
                  setShown(settings);
                }}
              />
            </Stack>
          )}
        </Popover.Dropdown>
      </Popover>
      {shown !== null && (
        <PlayerSettings
          roomId={player.roomId}
          {...shown}
          onClose={(): void => setShown(null)}
        />
      )}
    </>
  );
}
