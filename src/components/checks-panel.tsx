"use client";

import { Group, Select, Stack, Table, Text } from "@mantine/core";
import type { ReachableResponse, SlotChecks } from "@api/contract";
import type { Client, Player } from "archipelago.js";
import { usePathname } from "next/navigation";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { AskHintModal } from "@/components/ask-hint-modal";
import { ClickableRow } from "@/components/clickable-row";
import { ColoredPart } from "@/components/colored-part";
import { HintNeedsModal } from "@/components/hint-needs-modal";
import { HintStateBadge } from "@/components/hint-state-badge";
import { PagedTable } from "@/components/paged-table";
import { QuerySearch, type QueryExample } from "@/components/query-search";
import { useAddressState } from "@/lib/address";
import {
  getCheckStore,
  toChecks,
  type Check,
  type CheckState,
} from "@/lib/check-store";
import type { ClientStore } from "@/lib/client-store";
import type { LinkedHint } from "@/lib/hint-links";
import {
  CHECK_LANGUAGE,
  createQueryContext,
  type QueryContext,
  type QuerySelf,
  type QuerySubject,
} from "@/lib/hint-query";
import { toHintPlayer, type HintId, type HintPlayer } from "@/lib/hint-store";
import { toPercentage } from "@/lib/player-progress";
import { useRoomActivity, useRoomId, useSlotChecks } from "@/lib/room-activity";
import { findTab } from "@/lib/room-paths";
import { playerPart } from "@/lib/server-feed";
import { useApi } from "@/lib/use-api";
import { useQuery, type Query } from "@/lib/use-query";
import { useLinkedHints, type LinkedHints } from "@/lib/use-linked-hints";

const EXAMPLES: readonly QueryExample[] = [
  { label: "Left", query: "" },
  { label: "Hinted", query: "isHinted: true" },
  { label: "Blocking", query: "isBlocking: true" },
  { label: "Done", query: "status: done" },
  { label: "All", query: "status: any" },
];

/** A check as the search sees it. */
type CheckRow = QuerySubject & { id: HintId; state: CheckState };

const REACHABLE_EXAMPLES: readonly QueryExample[] = [
  { label: "Reachable", query: "isReachable: true" },
  ...EXAMPLES,
];

const REACHABLE_MS: number = 10_000;

/** What everyone can reach, while someone looks at it. Null when unknown. */
function useReachable(client: Client): ReachableResponse | null {
  const roomId: string | null = useRoomId(client);
  const isOpen: boolean = findTab(usePathname()) === "checks";
  return useApi<ReachableResponse>(
    roomId !== null && isOpen ? `/rooms/${roomId}/reachable` : null,
    REACHABLE_MS,
  ).data;
}

/** Every check in the world of the connected player, or of anyone in our rooms. */
export function ChecksPanel({ client }: { client: Client }): ReactElement {
  const store: ClientStore<readonly Check[]> = getCheckStore(client);
  const ownChecks: readonly Check[] = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const hints: LinkedHints = useLinkedHints(client);
  const { linked }: LinkedHints = hints;
  const [openedId, setOpenedId] = useState<HintId | null>(null);
  const [askedLocation, setAskedLocation] = useState<string | null>(null);
  const self: Player = client.players.self;
  const { slot, name, alias }: QuerySelf = self;

  const activity = useRoomActivity(client);
  const players: HintPlayer[] = Object.keys(activity?.players ?? {}).map(
    (one: string): HintPlayer => toHintPlayer(client, Number(one)),
  );
  // Empty for the connected player, as a kept address can be used as another one.
  const [chosen, setChosen] = useAddressState<string>("checksOf", "");
  const shownSlot: number =
    players.find(
      (player: HintPlayer): boolean => String(player.slot) === chosen,
    )?.slot ?? slot;
  const isOwn: boolean = shownSlot === slot;
  const others: SlotChecks | null = useSlotChecks(
    client,
    isOwn ? null : shownSlot,
  );
  const checks: readonly Check[] = useMemo(
    (): readonly Check[] =>
      isOwn
        ? ownChecks
        : toChecks(
            client,
            shownSlot,
            [...(others?.done ?? []), ...(others?.left ?? [])],
            new Set<number>(others?.left),
          ),
    [client, isOwn, shownSlot, ownChecks, others],
  );
  const reachable: ReachableResponse | null = useReachable(client);
  const reachableIds: ReadonlySet<HintId> | null =
    useMemo((): ReadonlySet<HintId> | null => {
      const list: number[] | undefined =
        reachable?.reachable?.[String(shownSlot)];
      return list
        ? new Set<HintId>(
            list.map(
              (location: number): HintId =>
                `${String(shownSlot)}:${String(location)}`,
            ),
          )
        : null;
    }, [reachable, shownSlot]);

  const rows: CheckRow[] = useMemo((): CheckRow[] => {
    const byId: Map<HintId, LinkedHint> = new Map<HintId, LinkedHint>(
      linked.map((hint: LinkedHint): [HintId, LinkedHint] => [hint.id, hint]),
    );
    return checks.map(({ id, location, done }: Check): CheckRow => {
      const hint: LinkedHint | undefined = byId.get(id);
      return {
        id,
        location,
        done,
        hint,
        reachable:
          reachableIds === null ? undefined : !done && reachableIds.has(id),
        state: done ? "done" : hint?.state === "blocked" ? "blocked" : "left",
      };
    });
  }, [checks, linked, reachableIds]);
  const context: QueryContext = useMemo(
    (): QueryContext =>
      createQueryContext(
        rows.flatMap(({ hint }: CheckRow): LinkedHint[] =>
          hint ? [hint] : [],
        ),
        { slot, name, alias },
        CHECK_LANGUAGE,
        { locations: rows.map(({ location }: CheckRow): string => location) },
      ),
    [rows, slot, name, alias],
  );
  const query: Query = useQuery("checkFilter", "", context);
  const { applied }: Query = query;
  const shown: CheckRow[] = useMemo(
    (): CheckRow[] => (applied.ok ? rows.filter(applied.test) : []),
    [rows, applied],
  );
  const doneCount: number = checks.filter(
    ({ done }: Check): boolean => done,
  ).length;

  return (
    <>
      <Stack>
        {players.length > 1 && (
          <Select
            label="Player"
            w={280}
            maw="100%"
            searchable
            allowDeselect={false}
            data={players.map((player: HintPlayer) => ({
              value: String(player.slot),
              label: `${player.name} (${player.game})`,
            }))}
            value={String(shownSlot)}
            onChange={(value: string | null): void =>
              setChosen(value === String(slot) ? "" : (value ?? ""))
            }
          />
        )}
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {doneCount} of {checks.length} done (
            {toPercentage({
              checked: doneCount,
              total: checks.length,
              exact: true,
            })}
            %)
            {reachableIds !== null &&
              `, ${String(rows.filter(({ reachable }: CheckRow): boolean => reachable === true).length)} reachable now`}
          </Text>
          {reachable?.isUpdating && (
            <Text size="xs" c="dimmed">
              Finding out what can be reached…
            </Text>
          )}
        </Group>
        <QuerySearch
          kind="checks"
          query={query}
          context={context}
          placeholder="Type a name, or a filter such as isHinted: true"
          examples={reachableIds === null ? EXAMPLES : REACHABLE_EXAMPLES}
          note="Done checks are hidden unless you add status: done or status: any."
        />
        {shown.length === 0 ? (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            {!isOwn && others === null
              ? "Loading…"
              : query.appliedText.trim() === "" && checks.length > 0
                ? "Every check is done."
                : "No checks match this search."}
          </Text>
        ) : (
          <PagedTable<CheckRow>
            key={`${String(shownSlot)} ${query.appliedText}`}
            columns={[
              { name: "State", isShort: true },
              "Location",
              "Hinted item",
              "For",
            ]}
            rows={shown}
            renderRow={(row: CheckRow): ReactElement => {
              const { id, location, state, done, hint, reachable }: CheckRow =
                row;
              return (
                <ClickableRow
                  key={id}
                  onOpen={
                    hint
                      ? (): void => setOpenedId(hint.id)
                      : done || !isOwn
                        ? undefined
                        : (): void => setAskedLocation(location)
                  }
                >
                  <Table.Td>
                    <HintStateBadge
                      state={
                        state === "left" && reachable ? "reachable" : state
                      }
                    />
                  </Table.Td>
                  <Table.Td>
                    <ColoredPart kind="location" text={location} />
                  </Table.Td>
                  <Table.Td>
                    {hint && <ColoredPart kind={hint.kind} text={hint.item} />}
                  </Table.Td>
                  <Table.Td>
                    {hint && (
                      <ColoredPart
                        {...playerPart(hint.receiver, self, hint.receiver.name)}
                      />
                    )}
                  </Table.Td>
                </ClickableRow>
              );
            }}
          />
        )}
      </Stack>
      <AskHintModal
        client={client}
        request={
          askedLocation === null
            ? null
            : {
                source: "items",
                names: { items: "", locations: askedLocation },
              }
        }
        onClose={(): void => setAskedLocation(null)}
      />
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
