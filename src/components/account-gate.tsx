"use client";

import type { Account } from "@api/contract";
import { Alert, Loader } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

import { useAccount } from "@/lib/account-store";

type AccountGateProps = {
  adminOnly?: boolean;
  children: (account: Account) => ReactNode;
};

/** Shows its content to people who are signed in, and says why to others. */
export function AccountGate({
  adminOnly = false,
  children,
}: AccountGateProps): ReactElement {
  const { status, account } = useAccount();
  if (status === "loading") {
    return <Loader size="sm" aria-label="Loading your account" />;
  }
  if (status === "off") {
    return (
      <Alert color="yellow" title="Accounts aren't available">
        This website runs without accounts, or can&apos;t reach them now.
      </Alert>
    );
  }
  if (account === null) {
    return (
      <Alert color="yellow" title="Sign in first">
        Use the button at the top right to sign in or make an account.
      </Alert>
    );
  }
  if (adminOnly && account.role !== "admin") {
    return (
      <Alert color="yellow" title="Only for admins">
        Your account isn&apos;t allowed to see this page.
      </Alert>
    );
  }
  return <>{children(account)}</>;
}
