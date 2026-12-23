import type { ReactElement, ReactNode } from "react";

import { ConnectionProvider } from "@/components/connection-provider";
import { TopBar } from "@/components/top-bar";

/**
 * The connection is in the layout, which stays when another of its pages opens, so
 * that logging in and moving between tabs keep it.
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
