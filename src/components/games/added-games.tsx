"use client";

import {
  GAME_BYTES_MAX,
  NOTE_MAX,
  type Apworld,
  type ApworldDecision,
  type ApworldState,
} from "@api/contract";
import {
  Alert,
  Badge,
  Button,
  FileButton,
  Group,
  Loader,
  Paper,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { useState, type ChangeEvent, type ReactElement } from "react";

import { ConfirmModal, type Confirmation } from "@/components/confirm-modal";
import { callApi, errorMessage } from "@/lib/api";
import { formatBytes, formatTime } from "@/lib/format";
import type { ApiData } from "@/lib/use-api";

const STATES: Record<ApworldState, { label: string; color: string }> = {
  pending: { label: "Waiting for an admin", color: "yellow" },
  approved: { label: "Ready", color: "green" },
  rejected: { label: "Refused", color: "red" },
};

type Action = "approve" | "refuse" | "remove";

function describe(action: Action, apworld: Apworld): Confirmation {
  const name: string = apworld.game ?? apworld.fileName;
  switch (action) {
    case "approve":
      return {
        title: `Approve ${name}?`,
        text: "It is a program. Here it runs without internet, away from the website, but players run it on their own computers too. Only approve it if you trust where it comes from.",
        button: "Approve",
        isRisky: false,
      };
    case "refuse":
      return {
        title: `Refuse ${name}?`,
        text: "The file is deleted. The person who sent it sees your answer.",
        button: "Refuse",
        isRisky: true,
      };
    case "remove":
      return {
        title: `Remove ${name}?`,
        text:
          apworld.state === "approved"
            ? "New games can't be made with it anymore. Rooms that already have their game go on."
            : "It is taken off this list.",
        button: "Remove",
        isRisky: true,
      };
  }
}

type AskedAction = { action: Action; apworld: Apworld };

function ActionModal({
  asked: { action, apworld },
  onClose,
}: {
  asked: AskedAction;
  onClose: (isDone: boolean) => void;
}): ReactElement {
  const [note, setNote] = useState<string>("");
  const path = `/apworlds/${apworld.id}`;
  return (
    <ConfirmModal
      confirmation={describe(action, apworld)}
      onConfirm={async (): Promise<void> => {
        if (action === "remove") {
          await callApi("DELETE", path);
          return;
        }
        const body: ApworldDecision = {
          isApproved: action === "approve",
          ...(note.trim() !== "" && { note: note.trim() }),
        };
        await callApi("POST", `${path}/decision`, { body });
      }}
      onClose={onClose}
    >
      {action === "approve" && (
        <>
          {apworld.requirements.length > 0 && (
            <Alert color="yellow" title="It asks for more Python packages">
              {apworld.requirements.join(", ")}. This website doesn&apos;t add
              them, so it only works if Archipelago already has them.
            </Alert>
          )}
          <Text size="sm" c="dimmed">
            It is tried right away, which can take a minute.
          </Text>
        </>
      )}
      {action === "refuse" && (
        <Textarea
          label="Why"
          description="Optional"
          maxLength={NOTE_MAX}
          autosize
          minRows={2}
          value={note}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>): void =>
            setNote(event.currentTarget.value)
          }
        />
      )}
    </ConfirmModal>
  );
}

function ApworldRow({
  apworld,
  isAdmin,
  onAsk,
}: {
  apworld: Apworld;
  isAdmin: boolean;
  onAsk: (asked: AskedAction) => void;
}): ReactElement {
  const { id, game, fileName, version, state, note, problem } = apworld;
  const name: string = game ?? fileName;
  const button = (
    action: Action,
    label: string,
    color?: string,
  ): ReactElement => (
    <Button
      size="compact-sm"
      variant={action === "approve" ? "filled" : "subtle"}
      {...(color !== undefined && { color })}
      aria-label={`${label} ${name}`}
      onClick={(): void => onAsk({ action, apworld })}
    >
      {label}
    </Button>
  );
  const details: string = [
    ...(game === null ? [] : [fileName]),
    ...(version === null ? [] : [`version ${version}`]),
    formatBytes(apworld.size),
  ].join(" · ");
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={600}>
          {name}
        </Text>
        <Text size="xs" c="dimmed">
          {details}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">
          {apworld.isOwn ? "You" : (apworld.uploader ?? "Deleted account")}
        </Text>
        <Text size="xs" c="dimmed">
          {formatTime(apworld.createdAt)}
        </Text>
      </Table.Td>
      <Table.Td maw={260}>
        <Badge variant="light" color={problem ? "red" : STATES[state].color}>
          {problem ? "Doesn't work" : STATES[state].label}
        </Badge>
        {(problem ?? note) !== null && (
          <Text
            size="xs"
            c="dimmed"
            mt={4}
            lineClamp={4}
            style={{ overflowWrap: "anywhere" }}
          >
            {problem ?? note}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Group gap="xs" justify="flex-end" wrap="nowrap">
          {state !== "rejected" && (
            <Button
              component="a"
              size="compact-sm"
              variant="default"
              href={`/api/apworlds/${id}/file`}
              download={fileName}
              aria-label={`Download ${name}`}
            >
              Download
            </Button>
          )}
          {isAdmin && state === "pending" && (
            <>
              {button("approve", "Approve")}
              {button("refuse", "Refuse", "red")}
            </>
          )}
          {(isAdmin ? state !== "pending" : state !== "approved") &&
            button("remove", "Remove", "gray")}
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}

/** The .apworld files that people added, and those that wait. */
export function AddedGames({
  isAdmin,
  list: { data: apworlds, error, reload },
}: {
  isAdmin: boolean;
  list: ApiData<Apworld[]>;
}): ReactElement {
  const [asked, setAsked] = useState<AskedAction | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(file: File | null): Promise<void> {
    if (file === null) return;
    if (file.size > GAME_BYTES_MAX) {
      setProblem("This file is too large.");
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      await callApi("POST", "/apworlds", { file });
    } catch (failure: unknown) {
      setProblem(errorMessage(failure));
    } finally {
      setSending(false);
      reload();
    }
  }

  return (
    <Paper withBorder p="lg">
      <Stack>
        <Group justify="space-between" align="flex-start">
          <Stack gap={4} flex={1} miw={240}>
            <Title order={2} size="h4">
              Added games
            </Title>
            <Text size="sm" c="dimmed">
              Games that Archipelago doesn&apos;t have itself, from .apworld
              files.{" "}
              {!isAdmin && "An admin looks at a file before it is used. "}
              Download the ones that you play for your own Archipelago.
            </Text>
          </Stack>
          <FileButton
            accept=".apworld"
            onChange={(file: File | null): void => void send(file)}
          >
            {(props: { onClick: () => void }): ReactElement => (
              <Button {...props} size="sm" loading={sending}>
                Add a game
              </Button>
            )}
          </FileButton>
        </Group>
        {(problem ?? error) !== null && (
          <Alert color="red">{problem ?? error}</Alert>
        )}
        {apworlds === null && error === null && (
          <Loader size="sm" aria-label="Loading the games" />
        )}
        {apworlds?.length === 0 && (
          <Text size="sm" c="dimmed" py="xl" ta="center">
            Nobody added a game yet.
          </Text>
        )}
        {apworlds !== null && apworlds.length > 0 && (
          <Table.ScrollContainer minWidth={760}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Game</Table.Th>
                  <Table.Th>Added by</Table.Th>
                  <Table.Th>State</Table.Th>
                  <Table.Th aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {apworlds.map((apworld: Apworld): ReactElement => (
                  <ApworldRow
                    key={apworld.id}
                    apworld={apworld}
                    isAdmin={isAdmin}
                    onAsk={setAsked}
                  />
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Stack>
      {asked !== null && (
        <ActionModal
          asked={asked}
          onClose={(isDone: boolean): void => {
            setAsked(null);
            if (isDone) reload();
          }}
        />
      )}
    </Paper>
  );
}
