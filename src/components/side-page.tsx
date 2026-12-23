import { Container } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

import { TopBar } from "@/components/top-bar";
import { PAGE_WIDTH } from "@/lib/page-width";

/** Around the pages next to the hints. The API checks the rights itself. */
export function SidePage({ children }: { children: ReactNode }): ReactElement {
  return (
    <main>
      <TopBar />
      <Container size={PAGE_WIDTH} py="md">
        {children}
      </Container>
    </main>
  );
}
