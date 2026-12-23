import { Flex } from "@mantine/core";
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
    // As high as the screen, so that the login can be in the middle of it.
    <Flex component="main" direction="column" mih="100dvh">
      <TopBar />
      <ConnectionProvider>{children}</ConnectionProvider>
    </Flex>
  );
}
