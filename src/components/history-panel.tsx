"use client";

import type { HistoryRow, RoomActivity } from "@api/contract";
import {
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import type { Client } from "archipelago.js";
import { useMemo, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { PagedTable } from "@/components/paged-table";
import { QuerySearch, type QueryExample } from "@/components/query-search";
import { RoomResults } from "@/components/room-results";
import { useAddressState } from "@/lib/address";
import { formatTime } from "@/lib/format";
import {
  createQueryContext,
  HISTORY_LANGUAGE,
  type QueryContext,
  type QuerySelf,
  type QuerySubject,
} from "@/lib/hint-query";
import { flagsKind, toHintPlayer, type HintPlayer } from "@/lib/hint-store";
import type { ReceivedItem } from "@/lib/item-store";
import { useHistory, useRoomActivity } from "@/lib/room-activity";
import { playerPart, type ItemKind } from "@/lib/server-feed";
import { useQuery, type Query } from "@/lib/use-query";

type View = "timeline" | "results";

const VIEWS: { value: View; label: string }[] = [
  { value: "timeline", label: "Timeline" },
  { value: "results", label: "Results" },
];

const EXAMPLES: readonly QueryExample[] = [
  { label: "All", query: "" },
  { label: "Progression", query: "type: progression" },
  { label: "Found by me", query: "from: me" },
  { label: "For me", query: "to: me" },
  { label: "For me by others", query: "to: me and not from: me" },
];

/** Something that was found, as the search sees it. */
type HistoryEntry = QuerySubject & {
  number: number;
  time: number;
  item: string;
  kind: ItemKind;
  finder: HintPlayer;
  receiver: HintPlayer;
};

function toEntries(
  client: Client,
  history: readonly HistoryRow[],
): HistoryEntry[] {
  const players: Map<number, HintPlayer> = new Map<number, HintPlayer>();
  const playerOf = (slot: number): HintPlayer => {
    const player: HintPlayer = players.get(slot) ?? toHintPlayer(client, slot);
    players.set(slot, player);
    return player;
  };
  return history
    .map(
      (
        [time, finderSlot, receiverSlot, itemId, locationId, flags]: HistoryRow,
        index: number,
      ): HistoryEntry => {
        const finder: HintPlayer = playerOf(finderSlot);
        const receiver: HintPlayer = playerOf(receiverSlot);
        const item: string = client.package.lookupItemName(
          receiver.game,
          itemId,
        );
        const location: string = client.package.lookupLocationName(
          finder.game,
          locationId,
        );
        const kind: ItemKind = flagsKind(flags);
        const number: number = index + 1;
        const received: ReceivedItem = {
          number,
          item,
          kind,
          sender: finder,
          location,
          hintId: null,
        };
        return {
          done: false,
          number,
          time,
          item,
          kind,
          finder,
          receiver,
          location,
          received,
        };
      },
    )
    .reverse();
}

function Timeline({
  client,
  history,
}: {
  client: Client;
  history: readonly HistoryRow[];
}): ReactElement {
  const { self } = client.players;
  const { slot, name, alias }: QuerySelf = self;
  const entries: HistoryEntry[] = useMemo(
    (): HistoryEntry[] => toEntries(client, history),
    [client, history],
  );
  const context: QueryContext = useMemo(
    (): QueryContext =>
      createQueryContext([], { slot, name, alias }, HISTORY_LANGUAGE, {
        players: entries.flatMap(
          ({ finder, receiver }: HistoryEntry): HintPlayer[] => [
            finder,
            receiver,
          ],
        ),
        items: entries.map(({ item }: HistoryEntry): string => item),
        locations: entries.map(
          ({ location }: HistoryEntry): string => location,
        ),
      }),
    [entries, slot, name, alias],
  );
  const query: Query = useQuery("historyFilter", "", context);
  const { applied }: Query = query;
  const shown: HistoryEntry[] = useMemo(
    (): HistoryEntry[] => (applied.ok ? entries.filter(applied.test) : []),
    [entries, applied],
  );

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {entries.length} found in this room
        {shown.length !== entries.length && `, ${String(shown.length)} shown`}
      </Text>
      <QuerySearch
        kind="history"
        query={query}
        context={context}
        placeholder="Type a name, or a filter such as to: me"
        examples={EXAMPLES}
      />
      {shown.length === 0 ? (
        <Text size="sm" c="dimmed" py="xl" ta="center">
          {entries.length === 0
            ? "Nobody has found anything yet."
            : "Nothing matches this search."}
        </Text>
      ) : (
        <PagedTable<HistoryEntry>
          key={query.appliedText}
          columns={["When", "Found by", "Item", "For", "Location"]}
          rows={shown}
          renderRow={({
            number,
            time,
            item,
            kind,
            finder,
            receiver,
            location,
          }: HistoryEntry): ReactElement => (
            <Table.Tr key={number}>
              <Table.Td c="dimmed" style={{ whiteSpace: "nowrap" }}>
                {time === 0
                  ? "Earlier"
                  : formatTime(new Date(time * 1000).toISOString())}
              </Table.Td>
              <Table.Td>
                <ColoredPart {...playerPart(finder, self, finder.name)} />
              </Table.Td>
              <Table.Td>
                <ColoredPart kind={kind} text={item} />
              </Table.Td>
              <Table.Td>
                <ColoredPart {...playerPart(receiver, self, receiver.name)} />
              </Table.Td>
              <Table.Td>
                <ColoredPart kind="location" text={location} />
              </Table.Td>
            </Table.Tr>
          )}
        />
      )}
    </Stack>
  );
}

/** Everything that was found in a room of this website, and how everyone did. */
export function HistoryPanel({ client }: { client: Client }): ReactElement {
  const activity: RoomActivity | null = useRoomActivity(client);
  const history: readonly HistoryRow[] | null = useHistory(client);
  const [view, setView] = useAddressState<View>("historyView", "timeline", [
    "timeline",
    "results",
  ]);
  if (activity === null) {
    return (
      <Text size="sm" c="dimmed" py="xl" ta="center">
        Only the rooms that this website hosts keep a history.
      </Text>
    );
  }
  return (
    <Stack>
      <Group justify="flex-end">
        <SegmentedControl<View>
          aria-label="History view"
          size="xs"
          data={VIEWS}
          value={view}
          onChange={setView}
        />
      </Group>
      {history === null ? (
        <Loader size="sm" aria-label="Loading the history" />
      ) : view === "timeline" ? (
        <Timeline client={client} history={history} />
      ) : (
        <RoomResults client={client} activity={activity} history={history} />
      )}
    </Stack>
  );
}
