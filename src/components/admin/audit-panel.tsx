"use client";

import { Paper, Stack, Text, VisuallyHidden } from "@mantine/core";
import type { ReactElement } from "react";

import { AdminGate } from "@/components/admin-gate";
import { WebsiteLogs } from "@/components/admin/audit-table";

/** What happened on this website, for the admin. */
export function AuditPanel(): ReactElement {
  return (
    <Stack>
      <VisuallyHidden component="h1">Logs</VisuallyHidden>
      <AdminGate>
        <Paper withBorder p="lg">
          <Stack>
            <Text size="sm" c="dimmed">
              What happened on this website in the last 180 days: rooms,
              players, sign-ins and problems. New entries appear by themselves.
              Click a name to see what it is. Crossed out ones were deleted.
            </Text>
            <WebsiteLogs />
          </Stack>
        </Paper>
      </AdminGate>
    </Stack>
  );
}
