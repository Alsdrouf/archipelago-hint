"use client";

import type { BackupCodesResponse, TwoFactorSetup } from "@api/contract";
import {
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  Paper,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import { QRCodeSVG } from "qrcode.react";
import { useState, type ReactElement } from "react";

import { CODE, PASSWORD } from "@/components/account-fields";
import { AccountForm } from "@/components/account-form";
import { CopyText } from "@/components/copy-text";
import { Section } from "@/components/security/section";
import { callApi } from "@/lib/api";

type StepsProps = { onChange: () => void; onClose: () => void };

function BackupCodes({
  codes,
  onClose,
}: {
  codes: string[];
  onClose: () => void;
}): ReactElement {
  return (
    <Stack>
      <Text size="sm">
        Save these backup codes somewhere safe. Each lets you in once without
        your phone, and they are only shown now.
      </Text>
      <SimpleGrid cols={2} spacing="xs">
        {codes.map((code: string): ReactElement => (
          <Code key={code} fz="sm" ta="center">
            {code}
          </Code>
        ))}
      </SimpleGrid>
      <Group justify="flex-end">
        <CopyButton value={codes.join("\n")}>
          {({ copied, copy }): ReactElement => (
            <Button variant="default" onClick={copy}>
              {copied ? "Copied" : "Copy all"}
            </Button>
          )}
        </CopyButton>
        <Button onClick={onClose}>I saved them</Button>
      </Group>
    </Stack>
  );
}

/** Password, then the app, then the backup codes. */
function TurnOnSteps({ onChange, onClose }: StepsProps): ReactElement {
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [isOn, setIsOn] = useState<boolean>(false);

  if (setup === null) {
    return (
      <AccountForm
        fields={[PASSWORD]}
        submitLabel="Continue"
        onSubmit={async ({ password }): Promise<void> => {
          setSetup(
            (await callApi("POST", "/auth/two-factor/enable", {
              body: { password },
            })) as TwoFactorSetup,
          );
        }}
      />
    );
  }
  if (isOn) return <BackupCodes codes={setup.backupCodes} onClose={onClose} />;
  return (
    <Stack>
      <Text size="sm">
        Scan this with an authenticator app, such as Google Authenticator, Aegis
        or your password manager.
      </Text>
      {/* Many apps can only read dark on light. */}
      <Paper bg="white" p="md" mx="auto" lh={0}>
        <QRCodeSVG value={setup.totpURI} size={200} title="QR code" />
      </Paper>
      <Text size="sm">Or type this key into the app:</Text>
      <CopyText
        value={new URL(setup.totpURI).searchParams.get("secret") ?? ""}
      />
      <AccountForm
        fields={[CODE]}
        submitLabel="Turn on"
        onSubmit={async ({ code }): Promise<void> => {
          await callApi("POST", "/auth/two-factor/verify-totp", {
            body: { code: code.replace(/\s/g, "") },
          });
          setIsOn(true);
          onChange();
        }}
      />
    </Stack>
  );
}

function NewCodesSteps({ onClose }: StepsProps): ReactElement {
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes !== null) return <BackupCodes codes={codes} onClose={onClose} />;
  return (
    <AccountForm
      fields={[PASSWORD]}
      submitLabel="Make new codes"
      onSubmit={async ({ password }): Promise<void> => {
        const { backupCodes } = (await callApi(
          "POST",
          "/auth/two-factor/generate-backup-codes",
          { body: { password } },
        )) as BackupCodesResponse;
        setCodes(backupCodes);
      }}
    >
      <Text size="xs" c="dimmed">
        The old ones stop working.
      </Text>
    </AccountForm>
  );
}

function TurnOffSteps({ onChange, onClose }: StepsProps): ReactElement {
  return (
    <AccountForm
      fields={[PASSWORD]}
      submitLabel="Turn off"
      onSubmit={async ({ password }): Promise<void> => {
        await callApi("POST", "/auth/two-factor/disable", {
          body: { password },
        });
        onChange();
        onClose();
      }}
    >
      <Text size="xs" c="dimmed">
        Your password alone is then enough to sign in.
      </Text>
    </AccountForm>
  );
}

type Task = "on" | "codes" | "off";
const TASKS: Record<
  Task,
  { title: string; Steps: (props: StepsProps) => ReactElement }
> = {
  on: { title: "Turn on two-step sign-in", Steps: TurnOnSteps },
  codes: { title: "New backup codes", Steps: NewCodesSteps },
  off: { title: "Turn off two-step sign-in", Steps: TurnOffSteps },
};

export function TwoFactorSection({
  isOn,
  onChange,
}: {
  isOn: boolean;
  onChange: () => void;
}): ReactElement {
  const [task, setTask] = useState<Task | null>(null);
  const close = (): void => setTask(null);
  const { title, Steps } = TASKS[task ?? "on"];
  return (
    <Section
      title="Two-step sign-in"
      text="After your password, also asks for a code from an app on your phone. Google, Discord and passkeys don't need it."
      actions={
        isOn ? (
          <>
            <Badge color="green">On</Badge>
            <Button
              size="xs"
              variant="default"
              onClick={(): void => setTask("codes")}
            >
              New backup codes
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={(): void => setTask("off")}
            >
              Turn off
            </Button>
          </>
        ) : (
          <Button size="xs" onClick={(): void => setTask("on")}>
            Turn on
          </Button>
        )
      }
    >
      {task !== null && (
        <Modal
          opened
          onClose={close}
          // The codes can't be shown again, so a stray click must not hide them.
          closeOnClickOutside={false}
          title={title}
        >
          <Steps onChange={onChange} onClose={close} />
        </Modal>
      )}
    </Section>
  );
}
