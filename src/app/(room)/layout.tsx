import type { ReactElement, ReactNode } from "react";

import { ColorSchemeSwitch } from "@/components/color-scheme-switch";
import { ConnectionPanel } from "@/components/connection-panel";

/**
 * The whole app is in the layout, which stays when the address changes, so that
 * moving between tabs keeps the connection. The pages only make addresses exist.
 */
export default function RoomLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <main>
      <ColorSchemeSwitch />
      <ConnectionPanel />
      {children}
    </main>
  );
}
