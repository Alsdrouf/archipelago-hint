"use client";

import { Anchor, Breadcrumbs, Text } from "@mantine/core";
import Link from "next/link";
import type { ReactElement } from "react";

import { LOGIN_PATH } from "@/lib/room-paths";

export type Crumb = { label: string; path: string };

const HOME: Crumb = { label: "Archipelago Hint", path: LOGIN_PATH };

type BreadcrumbProps = {
  /** The pages between the start and this one. */
  parents?: readonly Crumb[];
  /** The name of this page. */
  current: string;
};

/** Where this page is, with links to the pages above it. */
export function Breadcrumb({
  parents = [],
  current,
}: BreadcrumbProps): ReactElement {
  return (
    <nav aria-label="Breadcrumb">
      <Breadcrumbs separatorMargin="xs" style={{ flexWrap: "wrap" }}>
        {[HOME, ...parents].map(({ label, path }: Crumb): ReactElement => (
          <Anchor key={path} component={Link} href={path} size="sm">
            {label}
          </Anchor>
        ))}
        <Text
          size="sm"
          c="dimmed"
          aria-current="page"
          style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}
        >
          {current}
        </Text>
      </Breadcrumbs>
    </nav>
  );
}
