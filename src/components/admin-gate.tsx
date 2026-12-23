"use client";

import { Alert, Loader } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

import { useSite } from "@/lib/site-store";

/** Shows its content to the admin, and says why to others. */
export function AdminGate({ children }: { children: ReactNode }): ReactElement {
  const { status, isAdmin } = useSite();
  if (status === "loading") return <Loader size="sm" aria-label="Loading" />;
  if (status === "off") {
    return (
      <Alert color="yellow" title="Not available">
        This website doesn&apos;t host games, or can&apos;t reach the server for
        it now.
      </Alert>
    );
  }
  if (!isAdmin) {
    return (
      <Alert color="yellow" title="Only for the admin">
        Use the button at the top right to sign in.
      </Alert>
    );
  }
  return <>{children}</>;
}
