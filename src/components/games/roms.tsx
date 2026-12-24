"use client";

import { GAME_BYTES_MAX, type Rom } from "@api/contract";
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
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { FileDrop } from "@/components/file-drop";
import { callApi, errorMessage, romFileUrl } from "@/lib/api";
import type { ApiData } from "@/lib/use-api";

type Result = { file: string; text: string; isAdded: boolean };

/** The ROMs that games ask for. Only for the admin. */
export function Roms({
  list: { data: roms, error, reload },
}: {
  list: ApiData<Rom[]>;
}): ReactElement {
  const [sending, setSending] = useState<boolean>(false);
  const [results, setResults] = useState<Result[]>([]);
  const [removing, setRemoving] = useState<Rom | null>(null);

  async function send(file: File): Promise<Result> {
    if (file.size > GAME_BYTES_MAX) {
      return { file: file.name, text: "It is too large.", isAdded: false };
    }
    try {
      const names = (await callApi(
        "POST",
        `/roms?name=${encodeURIComponent(file.name)}`,
        { file },
      )) as string[];
      return { file: file.name, text: names.join(", "), isAdded: true };
    } catch (failure: unknown) {
      return { file: file.name, text: errorMessage(failure), isAdded: false };
    }
  }

  async function sendAll(files: File[]): Promise<void> {
    setSending(true);
    setResults([]);
    // One after the other, as the website takes one change at a time.
    for (const file of files) {
      const result: Result = await send(file);
      setResults((current: Result[]): Result[] => [...current, result]);
      reload();
    }
    setSending(false);
  }

  return (
    <Paper withBorder p="lg">
      <FileDrop
        text="Drop the ROMs to add them"
        isDisabled={sending}
        onFiles={(files: File[]): void => void sendAll(files)}
      >
        <Stack>
          <Group justify="space-between" align="flex-start">
            <Stack gap={4} flex={1} miw={240}>
              <Title order={2} size="h4">
                ROMs
              </Title>
              <Text size="sm" c="dimmed">
                Some games can only be made with their original file. Add your
                own, under any name, or drop them here. This website recognizes
                them, only uses them to make games, and never lets anyone
                download them.
              </Text>
            </Stack>
            <FileButton
              multiple
              onChange={(files: File[]): void => void sendAll(files)}
            >
              {(props: { onClick: () => void }): ReactElement => (
                <Button {...props} size="sm" loading={sending}>
                  Add ROMs
                </Button>
              )}
            </FileButton>
          </Group>
          {results.map(
            ({ file, text, isAdded }: Result, index: number): ReactElement => (
              <Alert
                key={index}
                color={isAdded ? "green" : "red"}
                title={isAdded ? `Added ${file}` : `Couldn't add ${file}`}
              >
                {text}
              </Alert>
            ),
          )}
          {error !== null && <Alert color="red">{error}</Alert>}
          {roms === null && error === null && (
            <Loader size="sm" aria-label="Loading the ROMs" />
          )}
          {roms !== null && (
            <Table.ScrollContainer minWidth={600}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Game</Table.Th>
                    <Table.Th>ROM</Table.Th>
                    <Table.Th>State</Table.Th>
                    <Table.Th aria-label="Actions" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {roms.map((rom: Rom): ReactElement => (
                    <Table.Tr key={rom.id}>
                      <Table.Td>{rom.games.join(", ")}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{rom.name}</Text>
                        <Text size="xs" c="dimmed">
                          {rom.fileName}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge
                          variant="light"
                          color={rom.isPresent ? "green" : "gray"}
                        >
                          {rom.isPresent ? "Added" : "Missing"}
                        </Badge>
                      </Table.Td>
                      <Table.Td ta="right">
                        {rom.isPresent && (
                          <Group gap="xs" justify="flex-end" wrap="nowrap">
                            <Button
                              component="a"
                              size="compact-sm"
                              variant="default"
                              aria-label={`Download ${rom.name}`}
                              href={romFileUrl(rom.id)}
                              download={rom.fileName}
                            >
                              Download
                            </Button>
                            <Button
                              size="compact-sm"
                              variant="subtle"
                              color="gray"
                              aria-label={`Remove ${rom.name}`}
                              disabled={sending}
                              onClick={(): void => setRemoving(rom)}
                            >
                              Remove
                            </Button>
                          </Group>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Stack>
      </FileDrop>
      {removing !== null && (
        <ConfirmModal
          confirmation={{
            title: `Remove ${removing.name}?`,
            text: "The file is deleted from this website. Games that need it can't be made anymore.",
            button: "Remove",
            isRisky: true,
          }}
          onConfirm={async (): Promise<void> => {
            await callApi("DELETE", `/roms/${encodeURIComponent(removing.id)}`);
          }}
          onClose={(isDone: boolean): void => {
            setRemoving(null);
            if (isDone) reload();
          }}
        />
      )}
    </Paper>
  );
}
