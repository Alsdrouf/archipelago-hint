"use client";

import {
  GAME_BYTES_MAX,
  type Apworld,
  type ApworldState,
  type NewApworld,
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
  Title,
} from "@mantine/core";
import dynamic from "next/dynamic";
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { FileDrop } from "@/components/file-drop";
import { NoLoader } from "@/components/part-loader";
import { callApi, errorMessage } from "@/lib/api";
import { formatBytes, formatTime } from "@/lib/format";
import type { ApiData } from "@/lib/use-api";

const ReviewModal = dynamic(
  () =>
    import("@/components/games/review-modal").then(
      ({ ReviewModal }) => ReviewModal,
    ),
  { loading: NoLoader },
);

const STATES: Record<ApworldState, { label: string; color: string }> = {
  pending: { label: "Waiting", color: "yellow" },
  approved: { label: "Ready", color: "green" },
  refused: { label: "Refused", color: "red" },
};

function ApworldRow({
  apworld,
  isAdmin,
  onReview,
  onRemove,
}: {
  apworld: Apworld;
  isAdmin: boolean;
  onReview: (apworld: Apworld) => void;
  onRemove: (apworld: Apworld) => void;
}): ReactElement {
  const { id, state, game, fileName, version, requirements } = apworld;
  const reason: string | null = apworld.problem ?? apworld.note;
  const name: string = game ?? fileName;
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
        <Text size="sm">{formatTime(apworld.createdAt)}</Text>
        {(isAdmin ? !apworld.isOwn : apworld.isOwn) && (
          <Text size="xs" c="dimmed">
            {isAdmin ? "By a player" : "By you"}
          </Text>
        )}
      </Table.Td>
      <Table.Td maw={260}>
        <Badge
          variant="light"
          color={apworld.problem ? "red" : STATES[state].color}
        >
          {apworld.problem ? "Doesn't work" : STATES[state].label}
        </Badge>
        {state === "pending" && !isAdmin && (
          <Text size="xs" c="dimmed" mt={4}>
            The admin has to approve it first.
          </Text>
        )}
        {reason !== null && (
          <Text
            size="xs"
            c="dimmed"
            mt={4}
            lineClamp={4}
            style={{ overflowWrap: "anywhere" }}
          >
            {reason}
          </Text>
        )}
        {isAdmin && state === "approved" && requirements.length > 0 && (
          <Text size="xs" c="dimmed" mt={4}>
            It asks for {requirements.join(", ")}, which this website
            doesn&apos;t add.
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Group gap="xs" justify="flex-end" wrap="nowrap">
          {state === "approved" && (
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
          {state === "pending" && isAdmin && (
            <Button
              size="compact-sm"
              aria-label={`Review ${name}`}
              onClick={(): void => onReview(apworld)}
            >
              Review
            </Button>
          )}
          {(isAdmin ? state !== "pending" : state !== "approved") && (
            <Button
              size="compact-sm"
              variant="subtle"
              color="gray"
              aria-label={`Remove ${name}`}
              onClick={(): void => onRemove(apworld)}
            >
              Remove
            </Button>
          )}
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}

type Problem = { file: string; text: string };

/** The .apworld files that people sent. The admin approves them. */
export function AddedGames({
  isAdmin,
  list: { data: apworlds, error, reload },
}: {
  isAdmin: boolean;
  list: ApiData<Apworld[]>;
}): ReactElement {
  const [isSending, setSending] = useState<boolean>(false);
  /** The id of the one that the admin looks at. */
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Apworld | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);

  const reviewed: Apworld | undefined = apworlds?.find(
    ({ id }: Apworld): boolean => id === reviewing,
  );

  /** Returns what is wrong with it, if anything. */
  async function send(file: File): Promise<string | null> {
    if (!/\.apworld$/i.test(file.name)) return "It isn't an .apworld file.";
    if (file.size > GAME_BYTES_MAX) return "It is too large.";
    try {
      const { id } = (await callApi("POST", "/apworlds", {
        file,
      })) as NewApworld;
      // Opens once the list has it.
      if (isAdmin) setReviewing(id);
      return null;
    } catch (failure: unknown) {
      return errorMessage(failure);
    }
  }

  async function sendAll(files: File[]): Promise<void> {
    if (files.length === 0) return;
    setSending(true);
    setProblems([]);
    // One after the other, as the website takes one change at a time.
    for (const file of files) {
      const text: string | null = await send(file);
      if (text !== null) {
        setProblems((current: Problem[]): Problem[] => [
          ...current,
          { file: file.name, text },
        ]);
      }
      reload();
    }
    setSending(false);
  }

  return (
    <Paper withBorder p="lg">
      <FileDrop
        text="Drop the .apworld files to add them"
        isDisabled={isSending}
        onFiles={(files: File[]): void => void sendAll(files)}
      >
        <Stack>
          <Group justify="space-between" align="flex-start">
            <Stack gap={4} flex={1} miw={240}>
              <Title order={2} size="h4">
                Added games
              </Title>
              <Text size="sm" c="dimmed">
                Games that Archipelago doesn&apos;t have itself, from .apworld
                files. Download the ones that you play for your own Archipelago.
                {isAdmin
                  ? " Drop files here to add them."
                  : " You can send one too, or drop it here. The admin looks at it first."}
              </Text>
            </Stack>
            <FileButton
              multiple
              accept=".apworld"
              onChange={(files: File[]): void => void sendAll(files)}
            >
              {(props: { onClick: () => void }): ReactElement => (
                <Button {...props} size="sm" loading={isSending}>
                  Add a game
                </Button>
              )}
            </FileButton>
          </Group>
          {problems.map(
            ({ file, text }: Problem, index: number): ReactElement => (
              <Alert key={index} color="red" title={`Couldn't add ${file}`}>
                {text}
              </Alert>
            ),
          )}
          {error !== null && <Alert color="red">{error}</Alert>}
          {apworlds === null && error === null && (
            <Loader size="sm" aria-label="Loading the games" />
          )}
          {apworlds?.length === 0 && (
            <Text size="sm" c="dimmed" py="xl" ta="center">
              No games were added yet.
            </Text>
          )}
          {apworlds !== null && apworlds.length > 0 && (
            <Table.ScrollContainer minWidth={760}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Game</Table.Th>
                    <Table.Th>Added</Table.Th>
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
                      onReview={({ id }: Apworld): void => setReviewing(id)}
                      onRemove={setRemoving}
                    />
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Stack>
      </FileDrop>
      {isAdmin && reviewed?.state === "pending" && (
        <ReviewModal
          apworld={reviewed}
          previous={
            apworlds?.find(
              ({ fileName, state }: Apworld): boolean =>
                fileName === reviewed.fileName && state === "approved",
            ) ?? null
          }
          onClose={(isDone: boolean): void => {
            setReviewing(null);
            if (isDone) reload();
          }}
        />
      )}
      {removing !== null && (
        <ConfirmModal
          confirmation={{
            title: `Remove ${removing.game ?? removing.fileName}?`,
            text:
              removing.state === "approved"
                ? "New games can't be made with it anymore. Rooms that already have their game go on."
                : "It is taken off this list.",
            button: "Remove",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `/apworlds/${removing.id}`);
            reload();
          }}
          onClose={(): void => setRemoving(null)}
        />
      )}
    </Paper>
  );
}
