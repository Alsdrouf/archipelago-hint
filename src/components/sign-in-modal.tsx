"use client";

import type { SignInProvider, SignInResponse } from "@api/contract";
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Divider,
  Modal,
  Stack,
  Tabs,
  Text,
} from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import {
  CODE,
  NEW_PASSWORD,
  NEW_USERNAME,
  PASSWORD,
  required,
} from "@/components/account-fields";
import { AccountForm, type AccountField } from "@/components/account-form";
import { useAccount } from "@/lib/account-store";
import { callApi, errorMessage } from "@/lib/api";
import { canUsePasskeys, signInWithPasskey } from "@/lib/passkeys";
import { PROVIDER_NAMES, signInWith } from "@/lib/providers";

const SIGN_IN_FIELDS: readonly AccountField<"username" | "password">[] = [
  {
    name: "username",
    label: "Username",
    autoComplete: "username",
    validate: required("Enter your username."),
  },
  PASSWORD,
];

const SIGN_UP_FIELDS: readonly AccountField<
  "username" | "next" | "repeated"
>[] = [NEW_USERNAME, ...(NEW_PASSWORD as typeof SIGN_UP_FIELDS)];

const BACKUP_CODE: AccountField<"code"> = {
  name: "code",
  label: "Backup code",
  description: "One of those you saved. Each works once.",
  autoComplete: "off",
  validate: required("Enter a backup code."),
};

type StepProps = { onDone: () => Promise<void> };

/** The ways that need no password. */
function OtherWays({ onDone }: StepProps): ReactElement | null {
  const { providers, hasPasskeys } = useAccount(({ signIn }) => signIn);
  const [busy, setBusy] = useState<SignInProvider | "passkey" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showsPasskeys: boolean = hasPasskeys && canUsePasskeys();
  if (providers.length === 0 && !showsPasskeys) return null;

  async function run(
    way: SignInProvider | "passkey",
    action: () => Promise<void>,
  ): Promise<void> {
    setBusy(way);
    setError(null);
    try {
      await action();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Stack gap="xs" mt="md">
      <Divider label="or" />
      {providers.map((provider: SignInProvider): ReactElement => (
        <Button
          key={provider}
          variant="default"
          loading={busy === provider}
          disabled={busy !== null}
          onClick={(): void => void run(provider, () => signInWith(provider))}
        >
          Continue with {PROVIDER_NAMES[provider]}
        </Button>
      ))}
      {showsPasskeys && (
        <Button
          variant="default"
          loading={busy === "passkey"}
          disabled={busy !== null}
          onClick={(): void =>
            void run("passkey", async (): Promise<void> => {
              await signInWithPasskey();
              await onDone();
            })
          }
        >
          Use a passkey
        </Button>
      )}
      {error !== null && <Alert color="red">{error}</Alert>}
    </Stack>
  );
}

/** After the password, for accounts with two-step sign-in. */
function CodeStep({
  onDone,
  onBack,
}: StepProps & { onBack: () => void }): ReactElement {
  const [usesBackup, setUsesBackup] = useState<boolean>(false);
  const [trustDevice, setTrustDevice] = useState<boolean>(false);
  return (
    <AccountForm
      // Empties the box when switching.
      key={String(usesBackup)}
      fields={[usesBackup ? BACKUP_CODE : CODE]}
      submitLabel="Sign in"
      extra={
        <Checkbox
          label="Don't ask for a code in this browser for 30 days"
          checked={trustDevice}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            setTrustDevice(event.currentTarget.checked)
          }
        />
      }
      onSubmit={async ({ code }): Promise<void> => {
        await callApi(
          "POST",
          usesBackup
            ? "/auth/two-factor/verify-backup-code"
            : "/auth/two-factor/verify-totp",
          { body: { code: code.replace(/\s/g, ""), trustDevice } },
        );
        await onDone();
      }}
    >
      <Anchor
        component="button"
        type="button"
        size="sm"
        ta="left"
        onClick={(): void => setUsesBackup(!usesBackup)}
      >
        {usesBackup ? "Use the app instead" : "Use a backup code instead"}
      </Anchor>
      <Anchor
        component="button"
        type="button"
        size="sm"
        ta="left"
        onClick={onBack}
      >
        Back to the password
      </Anchor>
      <Text size="xs" c="dimmed">
        Lost both? Ask an admin of this site to turn it off for you.
      </Text>
    </AccountForm>
  );
}

function SignInSteps({ onClose }: { onClose: () => void }): ReactElement {
  const [needsCode, setNeedsCode] = useState<boolean>(false);

  async function finish(): Promise<void> {
    await useAccount.getState().refresh();
    onClose();
  }

  if (needsCode) {
    return (
      <CodeStep onDone={finish} onBack={(): void => setNeedsCode(false)} />
    );
  }
  return (
    <>
      <Tabs defaultValue="in" keepMounted={false}>
        <Tabs.List grow mb="md">
          <Tabs.Tab value="in">Sign in</Tabs.Tab>
          <Tabs.Tab value="up">Create an account</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="in">
          <AccountForm
            fields={SIGN_IN_FIELDS}
            submitLabel="Sign in"
            onSubmit={async ({ username, password }): Promise<void> => {
              const { twoFactorRedirect } = (await callApi(
                "POST",
                "/auth/sign-in/username",
                { body: { username, password } },
              )) as SignInResponse;
              if (twoFactorRedirect) setNeedsCode(true);
              else await finish();
            }}
          >
            <Text size="xs" c="dimmed">
              Forgot your password? Ask an admin of this site to reset it.
            </Text>
          </AccountForm>
        </Tabs.Panel>
        <Tabs.Panel value="up">
          <AccountForm
            fields={SIGN_UP_FIELDS}
            submitLabel="Create account"
            onSubmit={async ({ username, next }): Promise<void> => {
              await callApi("POST", "/auth/sign-up/email", {
                body: { username, password: next },
              });
              await finish();
            }}
          />
        </Tabs.Panel>
      </Tabs>
      <OtherWays onDone={finish} />
    </>
  );
}

export function SignInModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}): ReactElement {
  return (
    <Modal opened={opened} onClose={onClose} title="Your account">
      <SignInSteps onClose={onClose} />
    </Modal>
  );
}
