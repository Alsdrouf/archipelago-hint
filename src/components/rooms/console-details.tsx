"use client";

import type { RoomPlayer } from "@api/contract";
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import type { Client } from "archipelago.js";
import { useMemo, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintDetails } from "@/components/feed-details";
import { HintStateBadge } from "@/components/hint-state-badge";
import type { ConsoleTarget } from "@/lib/console-line";
import { toHintPlayer, type RoomHint } from "@/lib/hint-store";
import { useRoomId } from "@/lib/room-activity";
import { playerPart } from "@/lib/server-feed";
import { useSession } from "@/lib/session-store";

type ConsoleDetailsProps = {
  roomId: string;
  players: readonly RoomPlayer[];
  target: ConsoleTarget;
  /** Null while nobody can connect. */
  onOpenHints: ((name: string) => void) | null;
  onClose: () => void;
};

/** What the line itself says, as the website isn't connected as a player. */
function LineDetails({
  players,
  target: { item, receiver, place, isFound },
  onOpenHints,
  onClose,
}: ConsoleDetailsProps): ReactElement {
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
        {place !== null && (
          <Text size="xs" c="dimmed">
            Connect as a player of this room to also see here what it needs and
            what it unlocks.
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

/** The same window as in the server feed, when the connection knows the check. */
function ConnectedDetails({
  client,
  ...props
}: ConsoleDetailsProps & { client: Client }): ReactElement {
  const { roomId, target, onClose } = props;
  const isThisRoom: boolean = useRoomId(client) === roomId;
  const hint: RoomHint | null = useMemo((): RoomHint | null => {
    const { item, receiver, place, isFound } = target;
    if (!isThisRoom || place === null) return null;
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
  }, [client, isThisRoom, target]);
  return hint === null ? (
    <LineDetails {...props} />
  ) : (
    <HintDetails client={client} hint={hint} onClose={onClose} />
  );
}

/** What a click on an item or check in the console opens. */
export function ConsoleDetails(props: ConsoleDetailsProps): ReactElement {
  const { session } = useSession();
  return session === null ? (
    <LineDetails {...props} />
  ) : (
    <ConnectedDetails {...props} client={session.client} />
  );
}
