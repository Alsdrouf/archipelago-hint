"use client";

import { Group, SegmentedControl, Stack, Table, Text } from "@mantine/core";
import type { Client, Player } from "archipelago.js";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { ClickableRow } from "@/components/clickable-row";
import { ColoredPart } from "@/components/colored-part";
import { HintNeedsModal } from "@/components/hint-needs-modal";
import { PagedTable } from "@/components/paged-table";
import { QuerySearch, type QueryExample } from "@/components/query-search";
import { useAddressState } from "@/lib/address";
import type { ClientStore } from "@/lib/client-store";
import {
  createQueryContext,
  ITEM_LANGUAGE,
  type QueryContext,
  type QuerySelf,
} from "@/lib/hint-query";
import { type HintId, type HintPlayer } from "@/lib/hint-store";
import { getItemStore, type ReceivedItem } from "@/lib/item-store";
import { playerPart, type ItemKind } from "@/lib/server-feed";
import { useLinkedHints, type LinkedHints } from "@/lib/use-linked-hints";
import { useQuery, type Query } from "@/lib/use-query";

type View = "history" | "totals";

const VIEWS: { value: View; label: string }[] = [
  { value: "history", label: "History" },
  { value: "totals", label: "Totals" },
];

const EXAMPLES: readonly QueryExample[] = [
  { label: "All", query: "" },
  { label: "Progression", query: "type: progression" },
  { label: "Useful", query: "type: useful" },
  { label: "Traps", query: "type: trap" },
  { label: "From others", query: "not from: me" },
];

const KIND_LABELS: Record<ItemKind, string> = {
  progression: "Progression",
  useful: "Useful",
  filler: "Filler",
  trap: "Trap",
};

type ItemTotal = {
  item: string;
  kind: ItemKind | undefined;
  count: number;
  /** Each sender once. Undefined stands for the server. */
  senders: Map<number, HintPlayer | undefined>;
};

function getTotals(items: readonly ReceivedItem[]): ItemTotal[] {
  const totals: Map<string, ItemTotal> = new Map<string, ItemTotal>();
  for (const { item, kind, sender } of items) {
    const total: ItemTotal = totals.get(item) ?? {
      item,
      kind,
      count: 0,
      senders: new Map<number, HintPlayer | undefined>(),
    };
    total.count += 1;
    total.kind ??= kind;
    total.senders.set(sender?.slot ?? 0, sender);
    totals.set(item, total);
  }
  return [...totals.values()].sort((a: ItemTotal, b: ItemTotal): number =>
    a.item.localeCompare(b.item, undefined, { numeric: true }),
  );
}

/** Every item the connected player received. */
export function ItemsPanel({ client }: { client: Client }): ReactElement {
  const store: ClientStore<readonly ReceivedItem[]> = getItemStore(client);
  const items: readonly ReceivedItem[] = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [view, setView] = useAddressState<View>("itemView", "history", [
    "history",
    "totals",
  ]);
  const [openedId, setOpenedId] = useState<HintId | null>(null);
  const hints: LinkedHints = useLinkedHints(client);
  const self: Player = client.players.self;
  const { slot, name, alias }: QuerySelf = self;

  const context: QueryContext = useMemo(
    (): QueryContext =>
      createQueryContext([], { slot, name, alias }, ITEM_LANGUAGE, {
        players: items.flatMap(({ sender }: ReceivedItem): HintPlayer[] =>
          sender ? [sender] : [],
        ),
        items: items.map(({ item }: ReceivedItem): string => item),
        locations: items.map(({ location }: ReceivedItem): string => location),
      }),
    [items, slot, name, alias],
  );
  const query: Query = useQuery("itemFilter", "", context);
  const { applied }: Query = query;
  const shown: ReceivedItem[] = useMemo(
    (): ReceivedItem[] =>
      applied.ok
        ? items
            .filter((received: ReceivedItem): boolean =>
              applied.test({
                done: false,
                location: received.location,
                received,
              }),
            )
            .reverse()
        : [],
    [items, applied],
  );
  const totals: ItemTotal[] = useMemo(
    (): ItemTotal[] => getTotals(shown),
    [shown],
  );

  const senderName = (sender: HintPlayer | undefined): ReactElement =>
    sender ? (
      <ColoredPart {...playerPart(sender, self, sender.name)} />
    ) : (
      <Text span inherit c="dimmed">
        Server
      </Text>
    );

  return (
    <>
      <Stack>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {items.length} received
            {shown.length !== items.length && `, ${String(shown.length)} shown`}
          </Text>
          <SegmentedControl<View>
            aria-label="Item view"
            size="xs"
            data={VIEWS}
            value={view}
            onChange={setView}
          />
        </Group>
        <QuerySearch
          kind="items"
          query={query}
          context={context}
          placeholder="Type a name, or a filter such as type: progression"
          examples={EXAMPLES}
        />
        {shown.length === 0 ? (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            {items.length === 0
              ? "No items received yet."
              : "No items match this search."}
          </Text>
        ) : view === "history" ? (
          <PagedTable<ReceivedItem>
            key={`history ${query.appliedText}`}
            columns={["#", "Item", "Type", "From", "Location"]}
            rows={shown}
            renderRow={(received: ReceivedItem): ReactElement => {
              const { number, item, kind, sender, location, hintId } = received;
              return (
                <ClickableRow
                  key={number}
                  onOpen={
                    hintId === null
                      ? undefined
                      : (): void => setOpenedId(hintId)
                  }
                >
                  <Table.Td c="dimmed">{number}</Table.Td>
                  <Table.Td>
                    <ColoredPart kind={kind ?? "text"} text={item} />
                  </Table.Td>
                  <Table.Td>{kind && KIND_LABELS[kind]}</Table.Td>
                  <Table.Td>{senderName(sender)}</Table.Td>
                  <Table.Td>
                    {hintId !== null ? (
                      <ColoredPart kind="location" text={location} />
                    ) : (
                      <Text span inherit c="dimmed">
                        {location}
                      </Text>
                    )}
                  </Table.Td>
                </ClickableRow>
              );
            }}
          />
        ) : (
          <PagedTable<ItemTotal>
            key={`totals ${query.appliedText}`}
            columns={["Item", "Count", "Type", "From"]}
            rows={totals}
            renderRow={({
              item,
              kind,
              count,
              senders,
            }: ItemTotal): ReactElement => (
              <Table.Tr key={item}>
                <Table.Td>
                  <ColoredPart kind={kind ?? "text"} text={item} />
                </Table.Td>
                <Table.Td>{count}</Table.Td>
                <Table.Td>{kind && KIND_LABELS[kind]}</Table.Td>
                <Table.Td>
                  <Group gap="xs">
                    {[...senders].map(
                      ([senderSlot, sender]: [
                        number,
                        HintPlayer | undefined,
                      ]): ReactElement => (
                        <span key={senderSlot}>{senderName(sender)}</span>
                      ),
                    )}
                  </Group>
                </Table.Td>
              </Table.Tr>
            )}
          />
        )}
      </Stack>
      <HintNeedsModal
        client={client}
        hintId={openedId}
        room={hints}
        self={self}
        onPick={setOpenedId}
        onClose={(): void => setOpenedId(null)}
      />
    </>
  );
}
