"use client";

import { APP_NAME } from "@api/contract";
import { Anchor, Breadcrumbs, Text } from "@mantine/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";

import { LOGIN_PATH } from "@/lib/room-paths";

const PAGE_NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ["/room", "Room"],
  ["/games", "Games"],
  ["/admin/log", "Logs"],
  ["/admin/sign-in", "Admin sign-in"],
]);

/**
 * The name of the website, then where this page is in it. The name looks the same on
 * every page, so that it doesn't change when another one opens.
 */
export function SiteTitle(): ReactElement {
  const page: string | undefined = PAGE_NAMES.get(usePathname());
  return (
    <nav aria-label="Breadcrumb">
      <Breadcrumbs separatorMargin="xs">
        <Anchor component={Link} href={LOGIN_PATH} c="inherit" fw={700}>
          {APP_NAME}
        </Anchor>
        {page !== undefined && (
          <Text c="dimmed" aria-current="page">
            {page}
          </Text>
        )}
      </Breadcrumbs>
    </nav>
  );
}
