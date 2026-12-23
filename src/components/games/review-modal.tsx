"use client";

import { NOTE_MAX, type Apworld, type ApworldDecision } from "@api/contract";
import {
  Alert,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { ApworldReportView } from "@/components/games/apworld-report";
import { callApi, errorMessage } from "@/lib/api";

type ReviewModalProps = {
  apworld: Apworld;
  /** The version that it would take the place of. */
  previous: Apworld | null;
  onClose: (isDone: boolean) => void;
};

/** Shows the admin what is in a file that someone sent, to approve or refuse it. */
export function ReviewModal({
  apworld,
  previous,
  onClose,
}: ReviewModalProps): ReactElement {
  const { id, game, fileName, version, requirements } = apworld;
  const [note, setNote] = useState<string>("");
  const [sending, setSending] = useState<"approve" | "refuse" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(isApproved: boolean): Promise<void> {
    setSending(isApproved ? "approve" : "refuse");
    setError(null);
    const body: ApworldDecision = {
      isApproved,
      ...(!isApproved && note.trim() !== "" && { note: note.trim() }),
    };
    try {
      await callApi("POST", `/apworlds/${id}/decision`, { body });
      onClose(true);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      setSending(null);
    }
  }

  return (
    <Modal
      opened
      size="lg"
      onClose={(): void => onClose(false)}
      title={`Review ${game ?? fileName}`}
    >
      <Stack>
        <Text size="sm">
          {apworld.isOwn ? "You" : "A player"} sent {fileName}
          {version !== null && `, version ${version}`}. It is a program that
          players also run on their own computers, so only approve it if you
          trust where it comes from.
        </Text>
        {previous !== null && (
          <Alert color="blue">
            It would replace the one that is here now
            {previous.version !== null && `, version ${previous.version}`}.
          </Alert>
        )}
        {requirements.length > 0 && (
          <Alert color="yellow" title="It asks for more Python packages">
            {requirements.join(", ")}. This website doesn&apos;t add them, so it
            only works if Archipelago already has them.
          </Alert>
        )}
        <ApworldReportView id={id} />
        {!apworld.isOwn && (
          <Textarea
            label="Why you refuse it"
            description="Optional. The player sees it."
            maxLength={NOTE_MAX}
            autosize
            minRows={1}
            value={note}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>): void =>
              setNote(event.currentTarget.value)
            }
          />
        )}
        {error !== null && (
          <Alert color="red" style={{ overflowWrap: "anywhere" }}>
            {error}
          </Alert>
        )}
        <Group justify="space-between">
          <Button
            component="a"
            variant="default"
            href={`/api/apworlds/${id}/file`}
            download={fileName}
          >
            Download
          </Button>
          <Group>
            <Button
              color="red"
              variant="light"
              disabled={sending === "approve"}
              loading={sending === "refuse"}
              onClick={(): void => void decide(false)}
            >
              Refuse
            </Button>
            <Button
              disabled={sending === "refuse"}
              loading={sending === "approve"}
              onClick={(): void => void decide(true)}
            >
              Approve
            </Button>
          </Group>
        </Group>
        <Text size="xs" c="dimmed" ta="right">
          Approving tries it right away, which can take a minute.
        </Text>
      </Stack>
    </Modal>
  );
}
