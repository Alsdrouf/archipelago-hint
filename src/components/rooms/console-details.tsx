"use client";

import type { RoomAddress, RoomPlayer, WatchResponse } from "@api/contract";
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import type { Client } from "archipelago.js";
import { useEffect, useMemo, useState, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintDetails } from "@/components/feed-details";
import { HintStateBadge } from "@/components/hint-state-badge";
import { callApi, errorMessage } from "@/lib/api";
import type { ConsoleTarget } from "@/lib/console-line";
import { toHintPlayer, type RoomHint } from "@/lib/hint-store";
import { useRoomId } from "@/lib/room-activity";
import { playerPart } from "@/lib/server-feed";
import { ConnectError } from "@/lib/server-address";
import { useSession } from "@/lib/session-store";
import { useSite } from "@/lib/site-store";

type ConsoleDetailsProps = {
  roomId: string;
  players: readonly RoomPlayer[];
  target: ConsoleTarget;
  /** Null while nobody can connect. */
  onOpenHints: ((name: string) => void) | null;
  onClose: () => void;
};

/** What the line itself says. */
function LineDetails({
  players,
  target: { item, receiver, place, isFound },
  note,
  onOpenHints,
  onClose,
}: ConsoleDetailsProps & {
  /** Why there isn't more. */
  note?: string;
}): ReactElement {
  const involved: RoomPlayer[] = players.filter(
    ({ slot }: RoomPlayer): boolean =>
      slot === receiver || slot === place?.finder,
  );
  const renderPlayer = (slot: number): ReactElement => (
    <ColoredPart
      {...playerPart(
        { slot },
        { slot: 0 },
        players.find((player: RoomPlayer): boolean => player.slot === slot)
          ?.name ?? `Player ${String(slot)}`,
      )}
    />
  );
  return (
    <Modal opened onClose={onClose} title="Details" size="lg">
      <Stack>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Text size="sm">
            <ColoredPart kind="item" text={item} /> for {renderPlayer(receiver)}
            {place === null ? (
              " was given by the server, not found in a world."
            ) : (
              <>
                {" "}
                is at <ColoredPart
                  kind="location"
                  text={place.location}
                /> in {renderPlayer(place.finder)}&apos;s world.
              </>
            )}
          </Text>
          {isFound && place !== null && <HintStateBadge state="found" />}
        </Group>
        {!isFound && (
          <Text size="sm" c="dimmed">
            It wasn&apos;t found yet when the server printed this.
          </Text>
        )}
        {note !== undefined && (
          <Text size="xs" c="dimmed" role="status">
            {note}
          </Text>
        )}
        <Group justify="flex-end">
          {onOpenHints !== null &&
            involved.map(({ slot, name }: RoomPlayer): ReactElement => (
              <Button
                key={slot}
                variant="default"
                onClick={(): void => onOpenHints(name)}
              >
                Open the hints of {name}
              </Button>
            ))}
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** What the line is about, or null when the connection doesn't know the check. */
function findHint(client: Client, target: ConsoleTarget): RoomHint | null {
  const { item, receiver, place, isFound } = target;
  if (place === null) return null;
  const finder = toHintPlayer(client, place.finder);
  const id: number | undefined = client.package.findPackage(finder.game)
    ?.locationTable[place.location];
  if (id === undefined) return null;
  return {
    id: `${String(place.finder)}:${String(id)}`,
    item,
    kind: "item",
    receiver: toHintPlayer(client, receiver),
    finder,
    location: place.location,
    entrance: place.entrance,
    found: isFound,
    wantedBy: [],
  };
}

/** The same window as in the server feed. */
function ClientDetails({
  client,
  self,
  ...props
}: ConsoleDetailsProps & {
  client: Client;
  self?: { slot: number };
}): ReactElement {
  const { target, onClose } = props;
  const hint: RoomHint | null = useMemo(
    (): RoomHint | null => findHint(client, target),
    [client, target],
  );
  return hint === null ? (
    <LineDetails {...props} />
  ) : (
    <HintDetails
      client={client}
      hint={hint}
      {...(self && { self })}
      onClose={onClose}
    />
  );
}

/** The admin looks at the room without being one of its players. */
const NOBODY = { slot: 0 } as const;
const LOADING = "Loading what it needs and what it unlocks…";

/**
 * Connects while the window is open, as the player who has to reach the check. The
 * room's server doesn't tell anyone, see room/watching.py.
 */
function WatchedDetails(
  props: ConsoleDetailsProps & { finder: RoomPlayer },
): ReactElement {
  const { roomId, finder } = props;
  const address: RoomAddress | null = useSite().room;
  const [client, setClient] = useState<Client | null>(null);
  const [note, setNote] = useState<string>(LOADING);

  useEffect((): (() => void) | undefined => {
    if (address === null) return undefined;
    const { domain, port }: RoomAddress = address;
    let isOpen: boolean = true;
    let opened: Client | undefined;
    const isClosed = (): boolean => !isOpen;
    async function open(): Promise<void> {
      const [{ connect }, { key }] = await Promise.all([
        import("@/lib/archipelago"),
        callApi(
          "POST",
          `/rooms/${roomId}/players/${String(finder.slot)}/watch`,
        ) as Promise<WatchResponse>,
      ]);
      if (isClosed()) return;
      if (key === null) {
        setNote(
          "Restart the room once to also see here what it needs and what it unlocks.",
        );
        return;
      }
      ({ client: opened } = await connect({
        host: domain,
        port: String(port),
        slot: finder.name,
        password: key,
      }));
      if (isClosed()) opened.socket.disconnect();
      else setClient(opened);
    }
    open().catch((failure: unknown): void => {
      if (isClosed()) return;
      setNote(
        `Couldn't load what it needs and what it unlocks. ${
          failure instanceof ConnectError
            ? failure.message
            : errorMessage(failure)
        }`,
      );
    });
    return (): void => {
      isOpen = false;
      opened?.socket.disconnect();
    };
  }, [address, roomId, finder.slot, finder.name]);

  return client === null ? (
    <LineDetails {...props} note={note} />
  ) : (
    <ClientDetails {...props} client={client} self={NOBODY} />
  );
}

/** Without a connection as a player of this room. */
function AdminDetails(props: ConsoleDetailsProps): ReactElement {
  const { players, target, onOpenHints } = props;
  const finder: RoomPlayer | undefined = players.find(
    ({ slot }: RoomPlayer): boolean => slot === target.place?.finder,
  );
  if (finder === undefined) return <LineDetails {...props} />;
  return onOpenHints === null ? (
    <LineDetails
      {...props}
      note="Start the room to also see here what it needs and what it unlocks."
    />
  ) : (
    <WatchedDetails {...props} finder={finder} />
  );
}

function ConnectedDetails({
  client,
  ...props
}: ConsoleDetailsProps & { client: Client }): ReactElement {
  const isThisRoom: boolean = useRoomId(client) === props.roomId;
  return isThisRoom ? (
    <ClientDetails {...props} client={client} />
  ) : (
    <AdminDetails {...props} />
  );
}

/** What a click on an item or check in the console opens. */
export function ConsoleDetails(props: ConsoleDetailsProps): ReactElement {
  const { session } = useSession();
  return session === null ? (
    <AdminDetails {...props} />
  ) : (
    <ConnectedDetails {...props} client={session.client} />
  );
}
