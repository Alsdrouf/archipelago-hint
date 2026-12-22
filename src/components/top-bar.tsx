import { Group } from "@mantine/core";
import type { ReactElement } from "react";

import { AccountMenu } from "@/components/account-menu";
import { ColorSchemeSwitch } from "@/components/color-scheme-switch";

/** The corner of every page. */
export function TopBar(): ReactElement {
  return (
    <Group
      gap="sm"
      pos="absolute"
      top="var(--mantine-spacing-md)"
      right="var(--mantine-spacing-md)"
    >
      <AccountMenu />
      <ColorSchemeSwitch />
    </Group>
  );
}
