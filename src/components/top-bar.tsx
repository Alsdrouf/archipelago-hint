import { Group } from "@mantine/core";
import { Suspense, type ReactElement } from "react";

import { ColorSchemeSwitch } from "@/components/color-scheme-switch";
import { SiteMenu } from "@/components/site-menu";

/** The corner of every page. */
export function TopBar(): ReactElement {
  return (
    <Group
      gap="sm"
      pos="absolute"
      top="var(--mantine-spacing-md)"
      right="var(--mantine-spacing-md)"
    >
      {/* It depends on the address, which pages for any room don't know yet. */}
      <Suspense fallback={null}>
        <SiteMenu />
      </Suspense>
      <ColorSchemeSwitch />
    </Group>
  );
}
