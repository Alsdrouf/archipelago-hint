import { APP_NAME } from "@api/contract";
import { Container, Group, Paper, Text } from "@mantine/core";
import { Suspense, type ReactElement } from "react";

import { SettingsMenu } from "@/components/settings-menu";
import { SiteMenu } from "@/components/site-menu";
import { SiteTitle } from "@/components/site-title";
import { PAGE_WIDTH } from "@/lib/page-width";

/** The box at the top of every page. */
export function TopBar(): ReactElement {
  return (
    <Container size={PAGE_WIDTH} w="100%" pt={{ base: "xs", sm: "lg" }}>
      <Paper
        component="header"
        withBorder
        px={{ base: "sm", sm: "lg" }}
        py={{ base: "xs", sm: "sm" }}
      >
        <Group justify="space-between" gap="xs">
          {/* Both depend on the address, which pages for any room don't know yet. */}
          <Suspense fallback={<Text fw={700}>{APP_NAME}</Text>}>
            <SiteTitle />
          </Suspense>
          <Group gap="xs">
            <Suspense fallback={null}>
              <SiteMenu />
            </Suspense>
            <SettingsMenu />
          </Group>
        </Group>
      </Paper>
    </Container>
  );
}
