"use client";

import {
  Alert,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { Client } from "archipelago.js";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { HintMap } from "@/components/hint-map";
import { HintNeedsModal } from "@/components/hint-needs-modal";
import { HintSearch } from "@/components/hint-search";
import { HintTable } from "@/components/hint-table";
import { linkHints, type HintState, type LinkedHint } from "@/lib/hint-links";
import {
  createQueryContext,
  parseQuery,
  searchHints,
  type ParsedQuery,
  type QueryContext,
} from "@/lib/hint-query";
import { getRuleNeeds, mergeNeeds } from "@/lib/hint-rules";
import {
  getHintStore,
  type HintId,
  type HintNeeds,
  type HintSnapshot,
  type HintStore,
  type RoomHint,
} from "@/lib/hint-store";

type View = "list" | "map";

const VIEWS: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];

export function HintsPanel({ client }: { client: Client }): ReactElement {
  const store: HintStore = getHintStore(client);
  const { status, hints, needs: marked }: HintSnapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [view, setView] = useState<View>("list");
  const [query, setQuery] = useState<string>("");
  // Results stay on the last complete query while the next one is typed.
  const [appliedQuery, setAppliedQuery] = useState<string>("");
  const [editedId, setEditedId] = useState<HintId | null>(null);

  const self: { slot: number } = client.players.self;
  const ruleNeeds: HintNeeds = useMemo(
    (): HintNeeds => getRuleNeeds(hints),
    [hints],
  );
  const needs: HintNeeds = useMemo(
    (): HintNeeds => mergeNeeds(ruleNeeds, marked),
    [ruleNeeds, marked],
  );
  const linked: LinkedHint[] = useMemo(
    (): LinkedHint[] => linkHints(hints, needs),
    [hints, needs],
  );
  const selfSlot: number = self.slot;
  const context: QueryContext = useMemo(
    (): QueryContext => createQueryContext(hints, selfSlot),
    [hints, selfSlot],
  );
  const parsed: ParsedQuery = useMemo(
    (): ParsedQuery => parseQuery(query, context),
    [query, context],
  );
  const shown: LinkedHint[] = useMemo(
    (): LinkedHint[] => searchHints(linked, parseQuery(appliedQuery, context)),
    [linked, appliedQuery, context],
  );
  const search = (next: string): void => {
    setQuery(next);
    if (parseQuery(next, context).ok) setAppliedQuery(next);
  };
  const edited: LinkedHint | null =
    linked.find((hint: LinkedHint): boolean => hint.id === editedId) ?? null;
  const count = (state: HintState): number =>
    linked.filter((hint: LinkedHint): boolean => hint.state === state).length;
  const wantedCount: number = linked.filter(
    (hint: LinkedHint): boolean => hint.wantedBy.length > 0,
  ).length;
  const setPriority = (hint: RoomHint, wanted: boolean): void =>
    store.setPriority(hint.id, wanted);
  const edit = (hint: LinkedHint): void => setEditedId(hint.id);

  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between">
          <Group gap="sm" align="baseline">
            <Title order={2} size="h4">
              Hints
            </Title>
            {status === "ready" && (
              <Text size="sm" c="dimmed">
                {count("open")} open, {count("blocked")} blocked,{" "}
                {count("found")} found
                {wantedCount > 0 && `, ${String(wantedCount)} priority`}
              </Text>
            )}
          </Group>
          <SegmentedControl<View>
            aria-label="Hint view"
            size="xs"
            data={VIEWS}
            value={view}
            onChange={setView}
          />
        </Group>
        {status === "loading" && <Loader size="sm" aria-label="Loading hints" />}
        {status === "failed" && (
          <Alert color="red" title="Couldn't load the hints">
            Disconnect and connect again to retry.
          </Alert>
        )}
        {status === "ready" && hints.length === 0 && (
          <Text size="sm" c="dimmed">
            No hints in this room yet. Send !hint and an item name to get one.
          </Text>
        )}
        {status === "ready" && hints.length > 0 && (
          <>
            <HintSearch
              query={query}
              error={parsed.ok ? null : parsed.message}
              context={context}
              onChange={search}
            />
            {shown.length === 0 ? (
              <Text size="sm" c="dimmed" py="xl" ta="center">
                No hints match this search.
              </Text>
            ) : view === "list" ? (
              <HintTable
                hints={shown}
                self={self}
                onEdit={edit}
                onPriority={setPriority}
              />
            ) : (
              <HintMap
                shown={shown}
                hints={linked}
                needs={needs}
                self={self}
                onEdit={edit}
              />
            )}
          </>
        )}
      </Stack>
      <HintNeedsModal
        hint={edited}
        hints={linked}
        needs={needs}
        ruleNeeds={ruleNeeds}
        self={self}
        onChange={store.setNeeds}
        onPriority={setPriority}
        onClose={(): void => setEditedId(null)}
      />
    </Paper>
  );
}
