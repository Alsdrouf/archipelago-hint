import type { ReactElement, ReactNode } from "react";

import { ConnectionProvider } from "@/components/connection-provider";
import { TopBar } from "@/components/top-bar";

/**
 * The room is in the layout, which stays when another of its pages opens, so that
 * moving between tabs keeps it as it is.
 */
export default function RoomLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <main>
      <TopBar />
      <ConnectionProvider>{children}</ConnectionProvider>
    </main>
  );
}
