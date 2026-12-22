import type { Metadata } from "next";
import type { ReactElement } from "react";

import { RoomsPanel } from "@/components/rooms/rooms-panel";

export const metadata: Metadata = { title: "Rooms · Archipelago Hint" };

export default function RoomsPage(): ReactElement {
  return <RoomsPanel />;
}
