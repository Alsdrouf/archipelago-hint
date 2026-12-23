"use client";

import { Button, Menu } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { usePathname } from "next/navigation";
import { useEffect, type ReactElement } from "react";

import { ChangePasswordModal, SignInModal } from "@/components/account-modals";
import { useAccount } from "@/lib/account-store";
import { callApi } from "@/lib/api";

type PageLink = { label: string; path: string; adminOnly: boolean };

const PAGES: readonly PageLink[] = [
  { label: "Rooms", path: "/rooms", adminOnly: false },
  { label: "Games", path: "/games", adminOnly: false },
  { label: "Manage users", path: "/admin/users", adminOnly: true },
];

/** Nothing when this website runs without accounts. */
export function AccountMenu(): ReactElement | null {
  const { status, account, refresh } = useAccount();
  const path: string = usePathname();
  const isAccountPage: boolean = PAGES.some(
    ({ path: page }: PageLink): boolean => path.startsWith(page),
  );
  const [signingIn, signIn] = useDisclosure(false);
  const [changing, change] = useDisclosure(false);
  useEffect((): void => void refresh(), [refresh]);

  async function signOut(): Promise<void> {
    // When it fails, this shows that the account is still signed in.
    await callApi("POST", "/auth/sign-out", { body: {} }).catch(
      (): null => null,
    );
    await refresh();
  }

  if (status !== "ready") return null;
  return (
    <>
      {account === null ? (
        <Button size="compact-sm" variant="default" onClick={signIn.open}>
          Sign in
        </Button>
      ) : (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button size="compact-sm" variant="default" maw={180}>
              {account.username}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Signed in as {account.role}</Menu.Label>
            {PAGES.filter(
              ({ adminOnly, path: page }: PageLink): boolean =>
                page !== path && (!adminOnly || account.role === "admin"),
            ).map(({ label, path: page }: PageLink): ReactElement => (
              <Menu.Item
                key={page}
                component="a"
                href={page}
                // In another tab, if leaving this page would leave the room.
                {...(!isAccountPage && { target: "_blank" })}
              >
                {label}
              </Menu.Item>
            ))}
            <Menu.Item onClick={change.open}>Change password</Menu.Item>
            <Menu.Item onClick={(): void => void signOut()}>Sign out</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
      <SignInModal opened={signingIn} onClose={signIn.close} />
      <ChangePasswordModal opened={changing} onClose={change.close} />
    </>
  );
}
