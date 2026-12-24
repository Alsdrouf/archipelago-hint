"use client";

import { Badge, Button } from "@mantine/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactElement } from "react";

import { useSite } from "@/lib/site-store";

type PageLink = { label: string; path: string };

const PAGES: readonly PageLink[] = [
  { label: "Room", path: "/room" },
  { label: "Games", path: "/games" },
];

/** Links to the other pages. Nothing when this website hosts no games. */
export function SiteMenu(): ReactElement | null {
  const { status, waitingGames, refresh } = useSite();
  const path: string = usePathname();
  useEffect((): void => void refresh(), [refresh]);

  if (status !== "ready") return null;
  return (
    <>
      {PAGES.map(({ label, path: page }: PageLink): ReactElement => (
        <Button
          key={page}
          component={Link}
          href={page}
          size="compact-sm"
          variant={page === path ? "light" : "subtle"}
          {...(page === path && { "aria-current": "page" })}
          {...(page === "/games" &&
            waitingGames > 0 && {
              rightSection: (
                <Badge
                  size="sm"
                  circle
                  color="orange"
                  aria-label={`${String(waitingGames)} waiting for you`}
                >
                  {waitingGames}
                </Badge>
              ),
            })}
        >
          {label}
        </Button>
      ))}
    </>
  );
}
