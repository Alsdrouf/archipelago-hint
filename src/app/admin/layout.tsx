import { Anchor, Container, Stack } from "@mantine/core";
import type { ReactElement } from "react";

import { TopBar } from "@/components/top-bar";

/** The API checks the role itself. These pages only show what it allows. */
export default function AdminLayout({
  children,
}: LayoutProps<"/admin">): ReactElement {
  return (
    <main>
      <TopBar />
      <Container size={960} py={{ base: 64, sm: 80 }}>
        <Stack gap="lg">
          <Anchor href="/" size="sm">
            Archipelago Hint
          </Anchor>
          {children}
        </Stack>
      </Container>
    </main>
  );
}
