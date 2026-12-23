"use client";

import type { SignInMethods } from "@api/contract";
import { Alert, Loader, Stack, VisuallyHidden } from "@mantine/core";
import type { ReactElement } from "react";

import { AdminGate } from "@/components/admin-gate";
import { PasskeysSection } from "@/components/security/passkeys";
import { PasswordSection } from "@/components/security/password";
import { TwoFactorSection } from "@/components/security/two-factor";
import { useSite } from "@/lib/site-store";
import { useApi, type ApiData } from "@/lib/use-api";

function Sections(): ReactElement {
  const { hasPasskeys } = useSite();
  const {
    data: methods,
    error,
    reload,
  }: ApiData<SignInMethods> = useApi<SignInMethods>("/account/sign-in-methods");
  return (
    <Stack>
      <PasswordSection />
      {error !== null && (
        <Alert color="red" title="Couldn't load how you sign in">
          {error}
        </Alert>
      )}
      {methods === null && error === null && (
        <Loader size="sm" aria-label="Loading how you sign in" />
      )}
      {methods !== null && (
        <>
          <TwoFactorSection isOn={methods.hasTwoFactor} onChange={reload} />
          {(hasPasskeys || methods.passkeys.length > 0) && (
            <PasskeysSection passkeys={methods.passkeys} onChange={reload} />
          )}
        </>
      )}
    </Stack>
  );
}

/** The admin's ways to sign in. */
export function SecurityPanel(): ReactElement {
  return (
    <Stack>
      <VisuallyHidden component="h1">Admin sign-in</VisuallyHidden>
      <AdminGate>
        <Sections />
      </AdminGate>
    </Stack>
  );
}
