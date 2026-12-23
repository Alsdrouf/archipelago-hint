"use client";

import type { Apworld, AuditEntry, AuditSubject } from "@api/contract";
import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { ApworldReportView } from "@/components/games/apworld-report";
import { YamlView } from "@/components/games/yaml-view";
import { PartLoader } from "@/components/part-loader";
import { RoomSummaryView } from "@/components/rooms/room-summary-view";
import { formatBytes, formatTime } from "@/lib/format";
import { useApi, type ApiData } from "@/lib/use-api";

const STATES: Record<Apworld["state"], string> = {
  pending: "Waits for you to review it on the Games page.",
  approved: "Approved, so it can be played here.",
  refused: "Refused.",
};

function ApworldView({ apworld }: { apworld: Apworld }): ReactElement {
  const { id, state, note, isOwn, fileName, game, version } = apworld;
  const facts: (string | null)[] = [
    game,
    version && `version ${version}`,
    formatBytes(apworld.size),
    `sent by ${isOwn ? "you" : "a player"} on ${formatTime(apworld.createdAt)}`,
  ];
  return (
    <Stack>
      <Text size="sm">
        {STATES[state]}
        {note !== null && ` ${note}`}
      </Text>
      <Text size="sm" c="dimmed">
        {facts.filter(Boolean).join(", ")}
      </Text>
      {apworld.problem !== null && (
        <Alert color="yellow">{apworld.problem}</Alert>
      )}
      <ApworldReportView id={id} />
      {/* The file itself isn't kept when it is refused. */}
      {state !== "refused" && (
        <Group justify="flex-end">
          <Button
            component="a"
            variant="default"
            href={`/api/apworlds/${id}/file`}
            download={fileName}
          >
            Download
          </Button>
        </Group>
      )}
    </Stack>
  );
}

function SubjectView({ subject }: { subject: AuditSubject }): ReactElement {
  switch (subject.type) {
    case "room":
      return <RoomSummaryView room={subject.room} />;
    case "settings":
      return (
        <Stack>
          <Text size="sm" c="dimmed">
            For {subject.game}, in the room {subject.roomName}. These are the
            settings as they are now.
          </Text>
          <YamlView name={subject.name} yaml={subject.yaml} />
        </Stack>
      );
    case "apworld":
      return <ApworldView apworld={subject.apworld} />;
  }
}

/** What an entry of the log is about, as it is now. */
export function SubjectModal({
  entry: { id, target },
  onClose,
}: {
  entry: AuditEntry;
  onClose: () => void;
}): ReactElement {
  const { data, error }: ApiData<AuditSubject> = useApi<AuditSubject>(
    `/audit/${String(id)}/subject`,
  );
  // It can have another name by now.
  let title: string = target;
  if (data?.type === "room") title = data.room.name;
  if (data?.type === "settings") title = `Settings of ${data.name}`;
  return (
    <Modal opened onClose={onClose} size="xl" title={title}>
      {error !== null && <Alert color="red">{error}</Alert>}
      {data === null && error === null && <PartLoader />}
      {data !== null && <SubjectView subject={data} />}
    </Modal>
  );
}
