import { Container } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

import { TopBar } from "@/components/top-bar";

/** Around the pages next to the hints. The API checks the rights itself. */
export function SidePage({ children }: { children: ReactNode }): ReactElement {
  return (
    <main>
      <TopBar />
      <Container size={960} py={{ base: 64, sm: 80 }}>
        {children}
      </Container>
    </main>
  );
}
