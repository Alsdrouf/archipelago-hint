import type { Metadata } from "next";
import type { ReactElement } from "react";

import { RoomPanel } from "@/components/rooms/room-panel";

export const metadata: Metadata = { title: "Room" };

export default function RoomPage(): ReactElement {
  return <RoomPanel />;
}
