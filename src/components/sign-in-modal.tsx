"use client";

import type { SignInResponse } from "@api/contract";
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Divider,
  Modal,
  Stack,
  Text,
} from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { CODE, PASSWORD, required } from "@/components/account-fields";
import { AccountForm, type AccountField } from "@/components/account-form";
import { callApi, errorMessage } from "@/lib/api";
import { canUsePasskeys, signInWithPasskey } from "@/lib/passkeys";
import { useSite } from "@/lib/site-store";

const BACKUP_CODE: AccountField<"code"> = {
  name: "code",
  label: "Backup code",
  description: "One of those you saved. Each works once.",
  autoComplete: "off",
  validate: required("Enter a backup code."),
};

type StepProps = { onDone: () => Promise<void> };

function PasskeyButton({ onDone }: StepProps): ReactElement | null {
  const { hasPasskeys } = useSite();
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  if (!hasPasskeys || !canUsePasskeys()) return null;

  async function signIn(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await signInWithPasskey();
      await onDone();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="xs" mt="md">
      <Divider label="or" />
      <Button
        variant="default"
        loading={busy}
        onClick={(): void => void signIn()}
      >
        Use a passkey
      </Button>
      {error !== null && <Alert color="red">{error}</Alert>}
    </Stack>
  );
}

/** After the password, with two-step sign-in. */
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
        Lost both? The README says how to start over, on the server itself.
      </Text>
    </AccountForm>
  );
}

function SignInSteps({ onClose }: { onClose: () => void }): ReactElement {
  const [needsCode, setNeedsCode] = useState<boolean>(false);

  async function finish(): Promise<void> {
    await useSite.getState().refresh();
    onClose();
  }

  if (needsCode) {
    return (
      <CodeStep onDone={finish} onBack={(): void => setNeedsCode(false)} />
    );
  }
  return (
    <>
      <AccountForm
        fields={[PASSWORD]}
        submitLabel="Sign in"
        onSubmit={async ({ password }): Promise<void> => {
          const { twoFactorRedirect } = (await callApi(
            "POST",
            "/auth/sign-in/username",
            { body: { password } },
          )) as SignInResponse;
          if (twoFactorRedirect) setNeedsCode(true);
          else await finish();
        }}
      >
        <Text size="xs" c="dimmed">
          Only for whoever runs this website. Players don&apos;t need to sign
          in.
        </Text>
      </AccountForm>
      <PasskeyButton onDone={finish} />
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
    <Modal opened={opened} onClose={onClose} title="Admin sign-in">
      <SignInSteps onClose={onClose} />
    </Modal>
  );
}
