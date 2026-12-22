"use client";

import { Button, Menu } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { usePathname } from "next/navigation";
import { useEffect, type ReactElement } from "react";

import { ChangePasswordModal, SignInModal } from "@/components/account-modals";
import { useAccount } from "@/lib/account-store";
import { callApi } from "@/lib/api";

const USERS_PATH = "/admin/users";

/** Nothing when this website runs without accounts. */
export function AccountMenu(): ReactElement | null {
  const { status, account, refresh } = useAccount();
  const path: string = usePathname();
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
            {account.role === "admin" && path !== USERS_PATH && (
              <Menu.Item
                // In another tab, as leaving this page would leave the room.
                component="a"
                href={USERS_PATH}
                target="_blank"
              >
                Manage users
              </Menu.Item>
            )}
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
