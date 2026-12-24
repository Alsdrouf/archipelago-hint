"use client";

import { APP_NAME } from "@api/contract";
import { Anchor, Breadcrumbs, Text } from "@mantine/core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactElement } from "react";

import { getAddressAfterLogin } from "@/lib/address";
import { findTab, LOGIN_PATH } from "@/lib/room-paths";
import { useSession } from "@/lib/session-store";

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
  const router = useRouter();
  const path: string = usePathname();
  const page: string | undefined = PAGE_NAMES.get(path);

  /** For those who are connected, their room is the home page instead of the login. */
  function goHome(event: { preventDefault: () => void }): void {
    const { session, isConnecting } = useSession.getState();
    if (session === null && !isConnecting) return;
    if (findTab(path)) event.preventDefault();
    else if (session !== null) {
      event.preventDefault();
      router.push(getAddressAfterLogin());
    }
  }

  return (
    <nav aria-label="Breadcrumb">
      <Breadcrumbs separatorMargin="xs">
        <Anchor
          component={Link}
          href={LOGIN_PATH}
          onNavigate={goHome}
          c="inherit"
          fw={700}
        >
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
