"use client";

import { Grid } from "@mantine/core";
import type { ReactElement } from "react";

import { RoomSummary } from "@/components/room-summary";
import { RoomTabs } from "@/components/room-tabs";
import { ServerFeedPanel } from "@/components/server-feed-panel";
import type { Session } from "@/lib/archipelago";

type RoomViewProps = {
  session: Session;
  onDisconnect: () => void;
};

/** Everything about the connected room. */
export function RoomView({
  session: { client, server, feed },
  onDisconnect,
}: RoomViewProps): ReactElement {
  return (
    <Grid>
      <Grid.Col span={{ base: 12, md: 4 }}>
        <RoomSummary
          client={client}
          server={server}
          onDisconnect={onDisconnect}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 8 }}>
        <ServerFeedPanel client={client} feed={feed} />
      </Grid.Col>
      <Grid.Col span={12}>
        <RoomTabs client={client} />
      </Grid.Col>
    </Grid>
  );
}
