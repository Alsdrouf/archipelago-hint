"use client";

import { Grid } from "@mantine/core";
import { usePathname, useRouter } from "next/navigation";
import type { ReactElement } from "react";

import { RoomNav, type RoomPart } from "@/components/room-nav";
import classes from "@/components/room-nav.module.css";
import { RoomSummary } from "@/components/room-summary";
import { RoomTabs } from "@/components/room-tabs";
import { ServerFeedPanel } from "@/components/server-feed-panel";
import { keepSettings, useAddressState } from "@/lib/address";
import type { Session } from "@/lib/archipelago";
import { useRoomActivity } from "@/lib/room-activity";
import { DEFAULT_TAB, findTab, type RoomTab } from "@/lib/room-paths";

type RoomViewProps = {
  session: Session;
  onDisconnect: () => void;
};

/** In the address, for a refresh. Empty for the tab that the path is for. */
const PART = "part";
const PARTS = ["", "players", "feed"] as const;

/** Everything about the connected room. Phones show one part of it at a time. */
export function RoomView({
  session: { client, server, feed },
  onDisconnect,
}: RoomViewProps): ReactElement {
  const router = useRouter();
  const tab: RoomTab = findTab(usePathname()) ?? DEFAULT_TAB;
  const [above, setAbove] = useAddressState<(typeof PARTS)[number]>(
    PART,
    "",
    PARTS,
  );
  const hasHistory: boolean =
    useRoomActivity(client) !== null || tab === "history";
  const current: RoomPart = above === "" ? tab : above;
  /** Only styles hide it, so that nothing changes on larger screens. */
  const hideUnless = (isShown: boolean): string =>
    isShown ? "" : (classes["away"] ?? "");

  function open(part: RoomPart): void {
    window.scrollTo({ top: 0 });
    if (part === "players" || part === "feed") {
      setAbove(part);
      return;
    }
    setAbove("");
    if (part !== tab) {
      router.push(keepSettings(`/${part}`, { [PART]: null }), {
        scroll: false,
      });
    }
  }

  return (
    <>
      <Grid>
        <Grid.Col
          span={{ base: 12, md: 4 }}
          className={hideUnless(current === "players")}
        >
          <RoomSummary
            client={client}
            server={server}
            onDisconnect={onDisconnect}
          />
        </Grid.Col>
        <Grid.Col
          span={{ base: 12, md: 8 }}
          className={hideUnless(current === "feed")}
        >
          <ServerFeedPanel
            client={client}
            feed={feed}
            isShown={current === "feed"}
          />
        </Grid.Col>
        <Grid.Col span={12} className={hideUnless(above === "")}>
          <RoomTabs client={client} hasHistory={hasHistory} />
        </Grid.Col>
      </Grid>
      <RoomNav current={current} hasHistory={hasHistory} onOpen={open} />
    </>
  );
}
