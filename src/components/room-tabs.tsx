"use client";

import { Paper, Tabs } from "@mantine/core";
import type { Client } from "archipelago.js";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactElement,
} from "react";

import { PartLoader } from "@/components/part-loader";
import { keepSettings, keepSettingsOnBack } from "@/lib/address";
import { DEFAULT_TAB, findTab, type RoomTab } from "@/lib/room-paths";

type PanelProps = { client: Client };

type TabContent = {
  label: (client: Client) => string;
  Panel: ComponentType<PanelProps>;
  /** Loads its code before the tab is opened. */
  preload: () => Promise<unknown>;
};

const TABS: Record<RoomTab, TabContent> = {
  hints: {
    label: (): string => "Hints",
    Panel: dynamic<PanelProps>(
      () =>
        import("@/components/hints-panel").then(({ HintsPanel }) => HintsPanel),
      { loading: PartLoader },
    ),
    preload: () => import("@/components/hints-panel"),
  },
  checks: {
    label: (client: Client): string => `Checks (${client.players.self.game})`,
    Panel: dynamic<PanelProps>(
      () =>
        import("@/components/checks-panel").then(
          ({ ChecksPanel }) => ChecksPanel,
        ),
      { loading: PartLoader },
    ),
    preload: () => import("@/components/checks-panel"),
  },
  items: {
    label: (): string => "Items",
    Panel: dynamic<PanelProps>(
      () =>
        import("@/components/items-panel").then(({ ItemsPanel }) => ItemsPanel),
      { loading: PartLoader },
    ),
    preload: () => import("@/components/items-panel"),
  },
  history: {
    label: (): string => "History",
    Panel: dynamic<PanelProps>(
      () =>
        import("@/components/history-panel").then(
          ({ HistoryPanel }) => HistoryPanel,
        ),
      { loading: PartLoader },
    ),
    preload: () => import("@/components/history-panel"),
  },
  tracker: {
    label: (): string => "Tracker",
    Panel: dynamic<PanelProps>(
      () =>
        import("@/components/tracker/tracker-panel").then(
          ({ TrackerPanel }) => TrackerPanel,
        ),
      { loading: PartLoader },
    ),
    preload: () => import("@/components/tracker/tracker-panel"),
  },
};
const TAB_ENTRIES = Object.entries(TABS) as [RoomTab, TabContent][];

/** The room's hints, the player's checks and items, and a PopTracker pack. */
export function RoomTabs({
  client,
  hasHistory,
}: PanelProps & {
  /** Only the rooms of this website keep it. */
  hasHistory: boolean;
}): ReactElement {
  const router = useRouter();
  const current: RoomTab = findTab(usePathname()) ?? DEFAULT_TAB;
  // A tab starts when it is first opened, then stays: Next.js only keeps the last
  // pages, and stops what runs in them, which would restart the tracker and the map.
  const [opened, setOpened] = useState<readonly RoomTab[]>([current]);
  if (!opened.includes(current)) setOpened([...opened, current]);
  useEffect(keepSettingsOnBack, []);
  useEffect((): void => {
    for (const [tab] of TAB_ENTRIES) router.prefetch(`/${tab}`);
  }, [router]);

  return (
    <Paper withBorder p="lg">
      <Tabs
        value={current}
        onChange={(tab: string | null): void => {
          if (tab !== null && tab !== current) {
            router.push(keepSettings(`/${tab}`), { scroll: false });
          }
        }}
        // The default mode resets the map each time its tab is left.
        keepMountedMode="display-none"
      >
        {/* Phones have the bar at the bottom, see room-nav.tsx. */}
        <Tabs.List aria-label="Room" visibleFrom="sm">
          {TAB_ENTRIES.filter(
            ([tab]: [RoomTab, TabContent]): boolean =>
              tab !== "history" || hasHistory,
          ).map(
            ([tab, { label, preload }]: [
              RoomTab,
              TabContent,
            ]): ReactElement => {
              const load = (): void => {
                preload().catch((): void => undefined);
              };
              return (
                <Tabs.Tab
                  key={tab}
                  value={tab}
                  onMouseEnter={load}
                  onFocus={load}
                >
                  {label(client)}
                </Tabs.Tab>
              );
            },
          )}
        </Tabs.List>
        {TAB_ENTRIES.map(
          ([tab, { Panel }]: [RoomTab, TabContent]): ReactElement => (
            <Tabs.Panel key={tab} value={tab} pt={{ base: 0, sm: "md" }}>
              {opened.includes(tab) && <Panel client={client} />}
            </Tabs.Panel>
          ),
        )}
      </Tabs>
    </Paper>
  );
}
