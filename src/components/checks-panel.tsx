"use client";

import { Button, Stack, Table, Text } from "@mantine/core";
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
import { HintStateBadge } from "@/components/hint-state-badge";
import { QuerySearch, type QueryExample } from "@/components/query-search";
import { getCheckStore, type Check, type CheckStore } from "@/lib/check-store";
import type { LinkedHint } from "@/lib/hint-links";
import {
  CHECK_LANGUAGE,
  createQueryContext,
  type QueryContext,
  type QuerySelf,
  type QuerySubject,
} from "@/lib/hint-query";
import type { HintId } from "@/lib/hint-store";
import { toPercentage } from "@/lib/player-progress";
import { playerPart } from "@/lib/server-feed";
import { useQuery, type Query } from "@/lib/use-query";
import { useLinkedHints, type LinkedHints } from "@/lib/use-linked-hints";

const EXAMPLES: readonly QueryExample[] = [
  { label: "Left", query: "" },
  { label: "Hinted", query: "isHinted: true" },
  { label: "Blocking", query: "isBlocking: true" },
  { label: "Done", query: "status: done" },
  { label: "All", query: "status: any" },
];

/** Some games have thousands of checks, too many to draw at once. */
const PAGE_SIZE: number = 200;

/** A check as the search sees it. */
type CheckRow = QuerySubject & { id: HintId };

/** Every check in the connected player's world. */
export function ChecksPanel({ client }: { client: Client }): ReactElement {
  const store: CheckStore = getCheckStore(client);
  const checks: readonly Check[] = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const hints: LinkedHints = useLinkedHints(client);
  const { linked }: LinkedHints = hints;
  const [limit, setLimit] = useState<number>(PAGE_SIZE);
  const [openedId, setOpenedId] = useState<HintId | null>(null);
  const self: Player = client.players.self;
  const { slot, name, alias }: QuerySelf = self;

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
        state: done ? "done" : hint?.state === "blocked" ? "blocked" : "left",
      };
    });
  }, [checks, linked]);
  const context: QueryContext = useMemo(
    (): QueryContext =>
      createQueryContext(
        rows.flatMap(({ hint }: CheckRow): LinkedHint[] =>
          hint ? [hint] : [],
        ),
        { slot, name, alias },
        CHECK_LANGUAGE,
        rows.map(({ location }: CheckRow): string => location),
      ),
    [rows, slot, name, alias],
  );
  const query: Query = useQuery("", context);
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
        <Text size="sm" c="dimmed">
          {doneCount} of {checks.length} done (
          {toPercentage({
            checked: doneCount,
            total: checks.length,
            exact: true,
          })}
          %)
        </Text>
        <QuerySearch
          query={{
            ...query,
            setText: (text: string): void => {
              query.setText(text);
              setLimit(PAGE_SIZE);
            },
          }}
          context={context}
          placeholder="Type a name, or a filter such as isHinted: true"
          examples={EXAMPLES}
          note="Done checks are hidden unless you add status: done or status: any."
        />
        {shown.length === 0 ? (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            {query.appliedText.trim() === "" && checks.length > 0
              ? "Every check is done."
              : "No checks match this search."}
          </Text>
        ) : (
          <Table.ScrollContainer minWidth={600} maxHeight={560}>
            <Table stickyHeader highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>State</Table.Th>
                  <Table.Th>Location</Table.Th>
                  <Table.Th>Hinted item</Table.Th>
                  <Table.Th>For</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {shown.slice(0, limit).map((row: CheckRow): ReactElement => {
                  const { id, location, state, hint }: CheckRow = row;
                  return (
                    <ClickableRow
                      key={id}
                      onOpen={
                        hint && !hint.found
                          ? (): void => setOpenedId(hint.id)
                          : undefined
                      }
                    >
                      <Table.Td>
                        <HintStateBadge state={state} />
                      </Table.Td>
                      <Table.Td>
                        <ColoredPart kind="location" text={location} />
                      </Table.Td>
                      <Table.Td>
                        {hint && (
                          <ColoredPart kind={hint.kind} text={hint.item} />
                        )}
                      </Table.Td>
                      <Table.Td>
                        {hint && (
                          <ColoredPart
                            {...playerPart(
                              hint.receiver,
                              self,
                              hint.receiver.name,
                            )}
                          />
                        )}
                      </Table.Td>
                    </ClickableRow>
                  );
                })}
              </Table.Tbody>
            </Table>
            {shown.length > limit && (
              <Button
                variant="default"
                fullWidth
                mt="xs"
                onClick={(): void => setLimit(limit + PAGE_SIZE)}
              >
                Show more ({shown.length - limit} left)
              </Button>
            )}
          </Table.ScrollContainer>
        )}
      </Stack>
      <HintNeedsModal
        hintId={openedId}
        room={hints}
        self={self}
        onPick={setOpenedId}
        onClose={(): void => setOpenedId(null)}
      />
    </>
  );
}
