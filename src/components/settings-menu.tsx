"use client";

import {
  ActionIcon,
  Button,
  Divider,
  Popover,
  Stack,
  Switch,
} from "@mantine/core";
import { useDisclosure, useReducedMotion } from "@mantine/hooks";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { AccentPicker } from "@/components/accent-picker";
import { ColorSchemeSwitch } from "@/components/color-scheme-switch";
import { NoLoader } from "@/components/part-loader";
import { callApi } from "@/lib/api";
import { useInstall } from "@/lib/app-install";
import { showGlass } from "@/lib/look";
import { useGlass, useMovingBackground } from "@/lib/saved-switch";
import { useSite } from "@/lib/site-store";

const SignInModal = dynamic(
  () =>
    import("@/components/sign-in-modal").then(({ SignInModal }) => SignInModal),
  { loading: NoLoader },
);

type PageLink = { label: string; path: string };

const ADMIN_PAGES: readonly PageLink[] = [
  { label: "Logs", path: "/admin/log" },
  { label: "Password and passkeys", path: "/admin/sign-in" },
];

function SlidersIcon(): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
      <circle cx={15} cy={8} r={3} />
      <circle cx={9} cy={16} r={3} />
    </svg>
  );
}

/** How the website looks in this browser. */
function LookSwitches(): ReactElement {
  const glass = useGlass();
  const moving = useMovingBackground();
  const wantsLessMotion: boolean = useReducedMotion();
  return (
    <>
      <ColorSchemeSwitch />
      <Switch
        size="md"
        label="Glass boxes"
        description="Shows the background softly through the boxes."
        checked={glass.isOn}
        onChange={(event: ChangeEvent<HTMLInputElement>): void => {
          const isOn: boolean = event.currentTarget.checked;
          glass.setIsOn(isOn);
          showGlass(isOn);
        }}
      />
      <Switch
        size="md"
        label="Moving background"
        description={
          wantsLessMotion
            ? "Off, as your computer is set to show less motion."
            : "The lines avoid the mouse and make waves."
        }
        checked={moving.isOn && !wantsLessMotion}
        disabled={wantsLessMotion}
        onChange={(event: ChangeEvent<HTMLInputElement>): void =>
          moving.setIsOn(event.currentTarget.checked)
        }
      />
    </>
  );
}

/** Signing in, or what only the admin has. */
function AdminLinks({
  onSignIn,
  onClose,
}: {
  onSignIn: () => void;
  onClose: () => void;
}): ReactElement {
  const { isAdmin, refresh } = useSite();

  async function signOut(): Promise<void> {
    onClose();
    // When it fails, this shows that the admin is still signed in.
    await callApi("POST", "/auth/sign-out", { body: {} }).catch(
      (): null => null,
    );
    await refresh();
  }

  if (!isAdmin) {
    return (
      <Button variant="default" fullWidth onClick={onSignIn}>
        Admin sign-in
      </Button>
    );
  }
  return (
    <Stack gap={4}>
      {ADMIN_PAGES.map(({ label, path }: PageLink): ReactElement => (
        <Button
          key={path}
          component={Link}
          href={path}
          variant="subtle"
          justify="flex-start"
          onClick={onClose}
        >
          {label}
        </Button>
      ))}
      <Button
        variant="subtle"
        color="gray"
        justify="flex-start"
        onClick={(): void => void signOut()}
      >
        Sign out
      </Button>
    </Stack>
  );
}

/** Everything in the top bar that isn't a page for players. */
export function SettingsMenu(): ReactElement {
  const { status } = useSite();
  const install: (() => Promise<void>) | null = useInstall();
  const [opened, { close, toggle }] = useDisclosure(false);
  const [signingIn, signIn] = useDisclosure(false);
  // Its code only loads when it first opens. It stays, to fade out.
  const [wasSigningIn, setWasSigningIn] = useState<boolean>(false);
  if (signingIn && !wasSigningIn) setWasSigningIn(true);
  return (
    <>
      <Popover
        opened={opened}
        onDismiss={close}
        position="bottom-end"
        width={290}
        trapFocus
        returnFocus
      >
        <Popover.Target>
          <ActionIcon
            variant="default"
            radius="xl"
            aria-label="Settings"
            title="Settings"
            onClick={toggle}
          >
            <SlidersIcon />
          </ActionIcon>
        </Popover.Target>
        <Popover.Dropdown aria-label="Settings">
          <Stack gap="sm">
            <LookSwitches />
            <AccentPicker />
            {install !== null && (
              <Button
                variant="default"
                fullWidth
                onClick={(): void => {
                  close();
                  void install();
                }}
              >
                Install as an app
              </Button>
            )}
            {/* Without a server of its own, this website has no admin. */}
            {status === "ready" && (
              <>
                <Divider />
                <AdminLinks
                  onSignIn={(): void => {
                    close();
                    signIn.open();
                  }}
                  onClose={close}
                />
              </>
            )}
          </Stack>
        </Popover.Dropdown>
      </Popover>
      {wasSigningIn && (
        <SignInModal opened={signingIn} onClose={signIn.close} />
      )}
    </>
  );
}
