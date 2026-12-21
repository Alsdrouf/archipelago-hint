"use client";

import { Paper, Tabs } from "@mantine/core";
import type { Client } from "archipelago.js";
import type { ReactElement } from "react";

import { ChecksPanel } from "@/components/checks-panel";
import { HintsPanel } from "@/components/hints-panel";
import { ItemsPanel } from "@/components/items-panel";

/** The room's hints, and the player's checks and items, each with a search. */
export function RoomTabs({ client }: { client: Client }): ReactElement {
  return (
    <Paper withBorder p="lg">
      <Tabs
        defaultValue="hints"
        // The default mode resets the map each time its tab is left.
        keepMountedMode="display-none"
      >
        <Tabs.List aria-label="Room">
          <Tabs.Tab value="hints">Hints</Tabs.Tab>
          <Tabs.Tab value="checks">
            Checks ({client.players.self.game})
          </Tabs.Tab>
          <Tabs.Tab value="items">Items</Tabs.Tab>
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
      </Tabs>
    </Paper>
  );
}
