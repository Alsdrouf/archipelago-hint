import { Loader } from "@mantine/core";
import type { Metadata } from "next";
import { Suspense, type ReactElement } from "react";

import { RoomPanel } from "@/components/rooms/room-panel";

export const metadata: Metadata = { title: "Room · Archipelago Hint" };

export default function RoomPage(): ReactElement {
  return (
    // Which room it is, is only known in the browser.
    <Suspense fallback={<Loader size="sm" aria-label="Loading the room" />}>
      <RoomPanel />
    </Suspense>
  );
}
