"use client";

import {
  Alert,
  Badge,
  Box,
  Button,
  Code,
  FileButton,
  Group,
  Loader,
  Modal,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { useDisclosure, useLocalStorage } from "@mantine/hooks";
import type { Client } from "archipelago.js";
import {
  useCallback,
  useMemo,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";

import { FileDrop } from "@/components/file-drop";
import { LayoutNode, ROOT_LAYOUTS } from "@/components/tracker/tracker-layout";
import {
  TrackerProvider,
  type TrackerContextValue,
} from "@/components/tracker/tracker-parts";
import {
  useTracker,
  type LogLine,
  type TrackerSession,
} from "@/lib/poptracker/use-tracker";
import type { Manifest } from "@/lib/poptracker/types";
import { useDetailsOnHover } from "@/lib/saved-switch";

const ZOOMS: { value: string; label: string }[] = [
  { value: "0.5", label: "S" },
  { value: "0.75", label: "M" },
  { value: "1", label: "L" },
];

function PickPack({
  session,
  label,
  asPictures = false,
}: {
  session: TrackerSession;
  label: string;
  /** Picks the zip with the open world's map pictures. */
  asPictures?: boolean;
}): ReactElement {
  return (
    <FileButton
      multiple
      onChange={(files: File[]): void => {
        if (files.length > 0) session.choose(files, asPictures);
      }}
      accept=".zip,.apworld,application/zip"
    >
      {(props: { onClick: () => void }): ReactElement => (
        <Button variant="default" size="xs" {...props}>
          {label}
        </Button>
      )}
    </FileButton>
  );
}

function Messages({ logs }: { logs: LogLine[] }): ReactElement {
  const [opened, { open, close }] = useDisclosure(false);
  const errors: number = logs.filter(
    (log: LogLine): boolean => log.isError,
  ).length;
  return (
    <>
      <Button variant="subtle" size="xs" onClick={open}>
        Pack messages
        {errors > 0 && (
          <Badge ml={6} size="xs" color="red" circle>
            {errors}
          </Badge>
        )}
      </Button>
      <Modal opened={opened} onClose={close} title="Pack messages" size="xl">
        {logs.length === 0 ? (
          <Text size="sm" c="dimmed">
            The pack hasn&apos;t written anything.
          </Text>
        ) : (
          <ScrollArea.Autosize mah="70vh">
            <Stack gap={4}>
              {logs.map((log: LogLine, index: number): ReactElement => (
                <Code
                  // Lines are only ever added at the end.
                  key={index}
                  block
                  c={log.isError ? "red" : undefined}
                >
                  {log.line}
                </Code>
              ))}
            </Stack>
          </ScrollArea.Autosize>
        )}
      </Modal>
    </>
  );
}

function EmptyTracker({
  session,
  game,
}: {
  session: TrackerSession;
  game: string;
}): ReactElement {
  return (
    <Stack align="center" gap="sm" py="xl" maw={560} mx="auto" ta="center">
      <Text fw={600}>Show a map for {game}</Text>
      <Text size="sm" c="dimmed">
        Choose or drop a PopTracker pack&apos;s zip here. It stays in this
        browser and isn&apos;t uploaded. The tracker follows your items and
        checks from the room. Packs run their own scripts, kept apart from this
        page, but only open packs you trust.
      </Text>
      <Text size="sm" c="dimmed">
        No pack for this game? Its .apworld may have a Universal Tracker map.
        The world&apos;s own Python code then tells what you can reach, if it
        supports tracking without a YAML file.
      </Text>
      <PickPack session={session} label="Open a pack" />
      {session.pickError !== "" && (
        <Text size="sm" c="red">
          {session.pickError}
        </Text>
      )}
    </Stack>
  );
}

/** A map for the connected player's game. Its files can be dropped on it. */
export function TrackerPanel({ client }: { client: Client }): ReactElement {
  const session: TrackerSession = useTracker(client);
  return (
    <FileDrop
      text="Drop the pack or .apworld to open it"
      onFiles={(files: File[]): void => {
        session.choose(files, session.pack?.needsPictures ?? false);
      }}
    >
      <TrackerBody client={client} session={session} />
    </FileDrop>
  );
}

function TrackerBody({
  client,
  session,
}: {
  client: Client;
  session: TrackerSession;
}): ReactElement {
  const game: string = client.players.self.game;
  const [zoom, setZoom] = useLocalStorage({
    key: "archipelago-hint:tracker-zoom",
    defaultValue: "0.75",
  });
  const { isOn: detailsOnHover, setIsOn: setDetailsOnHover } =
    useDetailsOnHover();
  const [chosenRoot, setChosenRoot] = useState<string>("");
  const { pack, layout, state, click }: TrackerSession = session;

  const imageUrl = useCallback(
    (path: string): string | null =>
      pack?.imageUrl(path, session.variant) ?? null,
    [pack, session.variant],
  );
  const context: TrackerContextValue | null = useMemo(
    (): TrackerContextValue | null =>
      layout && state ? { layout, state, imageUrl, click } : null,
    [layout, state, imageUrl, click],
  );

  if (session.status === "searching") {
    return (
      <Group justify="center" py="xl">
        <Loader size="sm" />
      </Group>
    );
  }
  if (!pack) return <EmptyTracker session={session} game={game} />;

  const manifest: Manifest = pack.manifest;
  const roots: string[] = layout
    ? ROOT_LAYOUTS.filter((name: string): boolean => name in layout.layouts)
    : [];
  const root: string | undefined = roots.includes(chosenRoot)
    ? chosenRoot
    : roots[0];
  const isOtherGame: boolean =
    manifest.gameName !== "" &&
    manifest.gameName.toLowerCase() !== game.toLowerCase();

  return (
    <Stack>
      <Group justify="space-between" gap="xs">
        <Group gap="xs">
          <Text fw={600}>{manifest.name}</Text>
          {manifest.version !== "" && (
            <Text size="sm" c="dimmed">
              {manifest.version}
            </Text>
          )}
          {isOtherGame && (
            <Badge color="yellow" variant="light">
              Made for {manifest.gameName}
            </Badge>
          )}
        </Group>
        <Group gap="xs">
          {manifest.variants.length > 1 && (
            <Select
              aria-label="Variant"
              size="xs"
              w={170}
              allowDeselect={false}
              data={manifest.variants.map(
                ({ id, name }: { id: string; name: string }) => ({
                  value: id,
                  label: name,
                }),
              )}
              value={session.variant}
              onChange={(value: string | null): void => {
                if (value !== null) session.setVariant(value);
              }}
            />
          )}
          {roots.length > 1 && (
            <Select
              aria-label="Layout"
              size="xs"
              w={150}
              allowDeselect={false}
              data={roots.map((name: string) => ({
                value: name,
                label: name
                  .replace("tracker_", "")
                  .replace(/^./, (c: string) => c.toUpperCase()),
              }))}
              value={root ?? null}
              onChange={(value: string | null): void => {
                if (value !== null) setChosenRoot(value);
              }}
            />
          )}
          <Switch
            size="xs"
            label="Details on hover"
            checked={detailsOnHover}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setDetailsOnHover(event.currentTarget.checked)
            }
          />
          <SegmentedControl
            aria-label="Size"
            size="xs"
            data={ZOOMS}
            value={zoom}
            onChange={setZoom}
          />
          <Messages logs={session.logs} />
          <PickPack session={session} label="Change pack" />
          <Button
            variant="subtle"
            color="red"
            size="xs"
            onClick={session.remove}
          >
            Remove
          </Button>
        </Group>
      </Group>

      {session.pickError !== "" && (
        <Alert color="red" variant="light">
          {session.pickError}
        </Alert>
      )}
      {state?.noMatch && (
        <Alert color="yellow" variant="light" title="No checks on this map">
          {isOtherGame
            ? `This map is for ${manifest.gameName}, but you're connected as a ${game} player. Connect with your ${manifest.gameName} slot to see its checks.`
            : "None of your checks in this room match this map's locations. It may be for another version of the game's world."}
        </Alert>
      )}
      {context && !state?.noMatch && state?.rules === "loading" && (
        <Group gap="xs">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Working out what you can reach…
          </Text>
        </Group>
      )}
      {!state?.noMatch && state?.rules === "unavailable" && (
        <Alert
          color="gray"
          variant="light"
          title="Can't tell what you can reach"
        >
          {state.rulesError} The map still shows what&apos;s done and hinted.
        </Alert>
      )}
      {pack.needsPictures && (
        <Alert color="yellow" variant="light" title="Map pictures are missing">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              This world keeps them in a separate zip, which its author usually
              shares next to the .apworld. Drop it here or choose it.
            </Text>
            <PickPack session={session} label="Add pictures" asPictures />
          </Stack>
        </Alert>
      )}
      {session.status === "failed" && (
        <Alert color="red" variant="light" title="The pack stopped">
          {session.error}
        </Alert>
      )}
      {session.status === "starting" && (
        <Group justify="center" py="xl">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Starting {session.fileName}…
          </Text>
        </Group>
      )}
      {context && root && (
        <TrackerProvider value={context}>
          <Box style={{ overflowX: "auto" }}>
            <Box style={{ zoom: Number(zoom) }}>
              <LayoutNode node={context.layout.layouts[root] ?? null} />
            </Box>
          </Box>
        </TrackerProvider>
      )}
      {context && !root && (
        <Text size="sm" c="dimmed">
          This pack has no tracker layout to show.
        </Text>
      )}
    </Stack>
  );
}
