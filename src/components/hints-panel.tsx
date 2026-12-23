"use client";

import {
  Alert,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import type { Client, Player } from "archipelago.js";
import dynamic from "next/dynamic";
import { useMemo, useState, type ReactElement } from "react";

import { HintNeedsModal } from "@/components/hint-needs-modal";
import { CAN_DO, HintSearch } from "@/components/hint-search";
import { HintTable } from "@/components/hint-table";
import { PartLoader } from "@/components/part-loader";
import type { HintState, LinkedHint } from "@/lib/hint-links";
import {
  createQueryContext,
  searchHints,
  type QueryContext,
  type QuerySelf,
} from "@/lib/hint-query";
import { useAddressState } from "@/lib/address";
import type { HintId } from "@/lib/hint-store";
import { useQuery, type Query } from "@/lib/use-query";
import { useLinkedHints, type LinkedHints } from "@/lib/use-linked-hints";

const HintMap = dynamic(
  () => import("@/components/hint-map").then(({ HintMap }) => HintMap),
  { loading: PartLoader },
);

type View = "list" | "map";

const VIEWS: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];

export function HintsPanel({ client }: { client: Client }): ReactElement {
  const room: LinkedHints = useLinkedHints(client);
  const { status, hints, linked, needs, ruleNeeds }: LinkedHints = room;
  const [view, setView] = useAddressState<View>("hintView", "list", [
    "list",
    "map",
  ]);
  const [editedId, setEditedId] = useState<HintId | null>(null);

  const self: Player = client.players.self;
  const { slot, name, alias }: QuerySelf = self;
  const context: QueryContext = useMemo(
    (): QueryContext => createQueryContext(hints, { slot, name, alias }),
    [hints, slot, name, alias],
  );
  const query: Query = useQuery("hintFilter", CAN_DO, context);
  const { applied, appliedText }: Query = query;
  const shown: LinkedHint[] = useMemo(
    (): LinkedHint[] => searchHints(linked, applied),
    [linked, applied],
  );
  const count = (state: HintState): number =>
    shown.filter((hint: LinkedHint): boolean => hint.state === state).length;
  const wantedCount: number = shown.filter(
    (hint: LinkedHint): boolean => hint.wantedBy.length > 0,
  ).length;
  const edit = (hint: LinkedHint): void => setEditedId(hint.id);

  return (
    <>
      <Stack>
        <Group justify="space-between">
          <div>
            {status === "ready" && (
              <Text size="sm" c="dimmed">
                {count("open")} open, {count("blocked")} blocked,{" "}
                {count("found")} found
                {wantedCount > 0 && `, ${String(wantedCount)} priority`}
              </Text>
            )}
          </div>
          <SegmentedControl<View>
            aria-label="Hint view"
            size="xs"
            data={VIEWS}
            value={view}
            onChange={setView}
          />
        </Group>
        {status === "loading" && (
          <Loader size="sm" aria-label="Loading hints" />
        )}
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
            <HintSearch query={query} context={context} />
            {shown.length === 0 ? (
              <Text size="sm" c="dimmed" py="xl" ta="center">
                No hints match this search.
              </Text>
            ) : view === "list" ? (
              <HintTable
                hints={shown}
                self={self}
                onEdit={edit}
                onPriority={room.setPriority}
              />
            ) : (
              <HintMap
                client={client}
                shown={shown}
                hints={linked}
                needs={needs}
                ruleNeeds={ruleNeeds}
                self={self}
                room={`${client.room.seedName}:${String(client.players.self.team)}`}
                search={appliedText}
                onEdit={edit}
                onLink={room.link}
                onUnlink={room.unlink}
              />
            )}
          </>
        )}
      </Stack>
      <HintNeedsModal
        client={client}
        hintId={editedId}
        room={room}
        self={self}
        onPick={setEditedId}
        onClose={(): void => setEditedId(null)}
      />
    </>
  );
}
