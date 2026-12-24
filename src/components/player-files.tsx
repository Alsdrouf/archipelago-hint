"use client";

import type {
  Apworld,
  CurrentRoomResponse,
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
import { formatBytes } from "@/lib/format";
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
  /** Only underlined when pointed at, for where there are many names. */
  isQuiet?: boolean;
  /** The name, as the list shows it. */
  children: ReactNode;
};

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
  onShowSettings,
}: Omit<PlayerFilesProps, "name" | "children" | "isQuiet"> & {
  onShowSettings: (player: RoomPlayer) => void;
}): ReactElement {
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
        <Text size="sm">This game needs no file from the room.</Text>
      )}
      {apworld && <ApworldFile apworld={apworld} />}
      {player && player.settingsId !== null && (
        <Button
          size="compact-sm"
          variant="default"
          onClick={(): void => onShowSettings(player)}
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
  isQuiet = false,
  children,
  ...player
}: PlayerFilesProps): ReactElement {
  const [opened, setOpened] = useState<boolean>(false);
  /** Not in the pop-up, as that closes with a click anywhere else. */
  const [shown, setShown] = useState<RoomPlayer | null>(null);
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
            {...(isQuiet
              ? { className: classes.link }
              : {
                  style: {
                    textDecoration: "underline dotted",
                    textUnderlineOffset: 4,
                    overflowWrap: "anywhere",
                  },
                })}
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
                onShowSettings={(details: RoomPlayer): void => {
                  setOpened(false);
                  setShown(details);
                }}
              />
            </Stack>
          )}
        </Popover.Dropdown>
      </Popover>
      {shown !== null && (
        <PlayerSettings
          roomId={player.roomId}
          player={shown}
          onClose={(): void => setShown(null)}
        />
      )}
    </>
  );
}
