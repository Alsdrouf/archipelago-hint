import type { Metadata } from "next";
import type { ReactElement } from "react";

import { GamesPanel } from "@/components/games/games-panel";

export const metadata: Metadata = { title: "Games" };

export default function GamesPage(): ReactElement {
  return <GamesPanel />;
}
