"use client";

import type { Account, SignInMethods } from "@api/contract";
import { Alert, Anchor, Loader, Stack, Title } from "@mantine/core";
import Link from "next/link";
import { useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import type { ReactElement } from "react";

import { AccountGate } from "@/components/account-gate";
import { Breadcrumb } from "@/components/breadcrumb";
import {
  PasswordSection,
  UsernameSection,
} from "@/components/security/credentials";
import { PasskeysSection } from "@/components/security/passkeys";
import { ProvidersSection } from "@/components/security/providers";
import { TwoFactorSection } from "@/components/security/two-factor";
import { useAccount } from "@/lib/account-store";
import { describeProviderProblem } from "@/lib/providers";
import { useApi, type ApiData } from "@/lib/use-api";

/** After coming back from Google or Discord. */
function Arrival(): ReactElement | null {
  const query: ReadonlyURLSearchParams = useSearchParams();
  const account: Account | null = useAccount((state) => state.account);
  const problem: string | null = query.get("error");
  if (problem !== null) {
    return (
      <Alert color="red" title="Couldn't use that account">
        {describeProviderProblem(problem)}
      </Alert>
    );
  }
  if (query.get("new") === null || account === null) return null;
  const next: string = query.get("next") ?? "/";
  return (
    <Alert color="green" title={`Welcome, ${account.username}!`}>
      Other players see this name. You can change it below.{" "}
      {/* Only a page of this website, as anyone can make a link to here. */}
      {/^\/(?![/\\])/.test(next) && (
        <Anchor component={Link} href={next} size="sm">
          Continue where you were
        </Anchor>
      )}
    </Alert>
  );
}

function Sections({ account }: { account: Account }): ReactElement {
  const { providers, hasPasskeys } = useAccount(({ signIn }) => signIn);
  const {
    data: methods,
    error,
    reload,
  }: ApiData<SignInMethods> = useApi<SignInMethods>("/account/sign-in-methods");
  return (
    <Stack>
      <UsernameSection username={account.username} />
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
          <PasswordSection
            hasPassword={methods.hasPassword}
            onChange={reload}
          />
          {methods.hasPassword && (
            <TwoFactorSection isOn={methods.hasTwoFactor} onChange={reload} />
          )}
          {(hasPasskeys || methods.passkeys.length > 0) && (
            <PasskeysSection
              passkeys={methods.passkeys}
              username={account.username}
              onChange={reload}
            />
          )}
          {(providers.length > 0 || methods.providers.length > 0) && (
            <ProvidersSection
              offered={providers}
              connected={methods.providers}
              onChange={reload}
            />
          )}
        </>
      )}
    </Stack>
  );
}

/** Someone's own name and ways to sign in. */
export function SecurityPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Your account" />
      <Title order={1} size="h2">
        Your account
      </Title>
      <Arrival />
      <AccountGate>
        {(account: Account): ReactElement => (
          // Afresh for another account, in case someone signs in as another.
          <Sections key={account.id} account={account} />
        )}
      </AccountGate>
    </Stack>
  );
}
