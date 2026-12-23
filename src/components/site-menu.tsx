"use client";

import { Badge, Button, Menu } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactElement } from "react";

import { NoLoader } from "@/components/part-loader";
import { callApi } from "@/lib/api";
import { useSite } from "@/lib/site-store";

const SignInModal = dynamic(
  () =>
    import("@/components/sign-in-modal").then(({ SignInModal }) => SignInModal),
  { loading: NoLoader },
);

type PageLink = { label: string; path: string };

const PAGES: readonly PageLink[] = [
  { label: "Room", path: "/room" },
  { label: "Games", path: "/games" },
];
const ADMIN_PAGES: readonly PageLink[] = [
  { label: "Admin log", path: "/admin/log" },
  { label: "Password and passkeys", path: "/admin/sign-in" },
];

/** Links to the other pages. Nothing when this website hosts no games. */
export function SiteMenu(): ReactElement | null {
  const { status, isAdmin, waitingGames, refresh } = useSite();
  const path: string = usePathname();
  const isSidePage: boolean = [...PAGES, ...ADMIN_PAGES].some(
    (page: PageLink): boolean => page.path === path,
  );
  // In another tab, if leaving this page would disconnect from the server.
  const target = isSidePage ? {} : { target: "_blank" };
  const [signingIn, signIn] = useDisclosure(false);
  // Its code only loads when it first opens. It stays, to fade out.
  const [wasSigningIn, setWasSigningIn] = useState<boolean>(false);
  if (signingIn && !wasSigningIn) setWasSigningIn(true);
  useEffect((): void => void refresh(), [refresh]);

  async function signOut(): Promise<void> {
    // When it fails, this shows that the admin is still signed in.
    await callApi("POST", "/auth/sign-out", { body: {} }).catch(
      (): null => null,
    );
    await refresh();
  }

  if (status !== "ready") return null;
  return (
    <>
      {PAGES.map(({ label, path: page }: PageLink): ReactElement => (
        <Button
          key={page}
          component={Link}
          href={page}
          {...target}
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
      {isAdmin ? (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button size="compact-sm" variant="default">
              Admin
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {ADMIN_PAGES.map(
              ({ label, path: page }: PageLink): ReactElement => (
                <Menu.Item key={page} component={Link} href={page} {...target}>
                  {label}
                </Menu.Item>
              ),
            )}
            <Menu.Item onClick={(): void => void signOut()}>Sign out</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      ) : (
        <Button size="compact-sm" variant="default" onClick={signIn.open}>
          Admin
        </Button>
      )}
      {wasSigningIn && (
        <SignInModal opened={signingIn} onClose={signIn.close} />
      )}
    </>
  );
}
