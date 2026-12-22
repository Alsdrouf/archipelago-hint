"use client";

import { Paper, Tabs } from "@mantine/core";
import type { Client } from "archipelago.js";
import { usePathname } from "next/navigation";
import { useEffect, type ReactElement } from "react";

import { ChecksPanel } from "@/components/checks-panel";
import { HintsPanel } from "@/components/hints-panel";
import { ItemsPanel } from "@/components/items-panel";
import { TrackerPanel } from "@/components/tracker/tracker-panel";
import { keepSettingsOnBack, openPath } from "@/lib/address";

const TABS: readonly string[] = ["hints", "checks", "items", "tracker"];

/** The room's hints, the player's checks and items, and a PopTracker pack. */
export function RoomTabs({ client }: { client: Client }): ReactElement {
  const path: string = usePathname().slice(1);
  useEffect(keepSettingsOnBack, []);

  return (
    <Paper withBorder p="lg">
      <Tabs
        // Each tab has its own path. The front page shows the hints.
        value={TABS.includes(path) ? path : "hints"}
        onChange={(tab: string | null): void => {
          if (tab !== null && tab !== path) openPath(`/${tab}`);
        }}
        // The default mode resets the map each time its tab is left.
        keepMountedMode="display-none"
      >
        <Tabs.List aria-label="Room">
          <Tabs.Tab value="hints">Hints</Tabs.Tab>
          <Tabs.Tab value="checks">
            Checks ({client.players.self.game})
          </Tabs.Tab>
          <Tabs.Tab value="items">Items</Tabs.Tab>
          <Tabs.Tab value="tracker">Tracker</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="hints" pt="md">
          <HintsPanel client={client} />
        </Tabs.Panel>
        <Tabs.Panel value="checks" pt="md">
          <ChecksPanel client={client} />
        </Tabs.Panel>
        <Tabs.Panel value="items" pt="md">
          <ItemsPanel client={client} />
        </Tabs.Panel>
        <Tabs.Panel value="tracker" pt="md">
          <TrackerPanel client={client} />
        </Tabs.Panel>
      </Tabs>
    </Paper>
  );
}
