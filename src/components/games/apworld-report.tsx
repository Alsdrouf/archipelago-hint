"use client";

import type {
  ApworldReport,
  Finding,
  FindingKind,
  FindingPlace,
} from "@api/contract";
import {
  Accordion,
  Alert,
  Badge,
  Code,
  Group,
  Loader,
  Stack,
  Text,
} from "@mantine/core";
import type { ReactElement } from "react";

import { useApi } from "@/lib/use-api";

type Explanation = { title: string; text: string; isUnusual: boolean };

const EXPLANATIONS: Record<FindingKind, Explanation> = {
  programs: {
    title: "Starts other programs",
    text: "Some games start their own client or emulator. Look at which program it is.",
    isUnusual: true,
  },
  code: {
    title: "Runs code made while it runs",
    text: "This can hide what it does. Some games use it to load their own data.",
    isUnusual: true,
  },
  secrets: {
    title: "Mentions passwords or places to send them",
    text: "Such as the passwords of a browser, or a Discord webhook. A game rarely needs this.",
    isUnusual: true,
  },
  hidden: {
    title: "Has hidden text",
    text: "Text that is packed or placed so that nobody reads it. It can also be a picture or a patch.",
    isUnusual: true,
  },
  included: {
    title: "Comes with programs or archives",
    text: "What is in these files wasn't checked.",
    isUnusual: true,
  },
  system: {
    title: "Reaches into other programs",
    text: "Clients often do this to talk to a running game.",
    isUnusual: false,
  },
  network: {
    title: "Uses the network",
    text: "Clients often do this to talk to the game or its emulator.",
    isUnusual: false,
  },
  files: {
    title: "Changes or deletes files",
    text: "Games often do this to write a patch or their settings.",
    isUnusual: false,
  },
  unread: {
    title: "Has code that couldn't be read",
    text: "It is damaged, or not written in Python, such as a script for an emulator.",
    isUnusual: false,
  },
};

const plural = (count: number, one: string): string =>
  `${count.toLocaleString()} ${one}${count === 1 ? "" : "s"}`;

function Place({ place }: { place: FindingPlace }): ReactElement {
  const { file, line, code, isImmediate } = place;
  return (
    <Stack gap={4}>
      <Group gap="xs">
        <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          {file}
          {line !== null && `, line ${String(line)}`}
        </Text>
        {isImmediate && (
          <Badge size="xs" color="red" variant="light">
            As soon as it loads
          </Badge>
        )}
      </Group>
      {code !== "" && (
        <Code block fz="xs" style={{ whiteSpace: "pre-wrap" }}>
          {code}
        </Code>
      )}
    </Stack>
  );
}

function FindingItem({
  finding: { kind, count, places },
}: {
  finding: Finding;
}): ReactElement {
  const { title, text, isUnusual } = EXPLANATIONS[kind];
  return (
    <Accordion.Item value={kind}>
      <Accordion.Control>
        <Group gap="xs" wrap="nowrap">
          <Badge
            color={isUnusual ? "red" : "yellow"}
            variant="light"
            style={{ flexShrink: 0 }}
          >
            {count}
          </Badge>
          <Text size="sm" fw={600}>
            {title}
          </Text>
        </Group>
      </Accordion.Control>
      <Accordion.Panel>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            {text}
          </Text>
          {places.map((place: FindingPlace): ReactElement => (
            <Place
              key={`${place.file}:${String(place.line ?? 0)}`}
              place={place}
            />
          ))}
          {count > places.length && (
            <Text size="sm" c="dimmed">
              And {count - places.length} more. Download the file to see all.
            </Text>
          )}
        </Stack>
      </Accordion.Panel>
    </Accordion.Item>
  );
}

function ReportDetails({ report }: { report: ApworldReport }): ReactElement {
  const { findings, addresses, checksum } = report;
  // The unusual ones first.
  const sorted: Finding[] = [true, false].flatMap(
    (isUnusual: boolean): Finding[] =>
      findings.filter(
        ({ kind }: Finding): boolean =>
          EXPLANATIONS[kind].isUnusual === isUnusual,
      ),
  );
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        {plural(report.codeLineCount, "line")} of code in{" "}
        {plural(report.codeFileCount, "file")}, of{" "}
        {plural(report.fileCount, "file")} in total. It was read without running
        it.
      </Text>
      {sorted.length === 0 ? (
        <Alert color="green">Nothing in the code stands out.</Alert>
      ) : (
        <Accordion variant="separated" multiple>
          {sorted.map((finding: Finding): ReactElement => (
            <FindingItem key={finding.kind} finding={finding} />
          ))}
        </Accordion>
      )}
      {addresses.length > 0 && (
        <Text size="sm" style={{ overflowWrap: "anywhere" }}>
          <Text span fw={600}>
            Websites it mentions:
          </Text>{" "}
          {addresses.join(", ")}
        </Text>
      )}
      <Text size="sm" style={{ overflowWrap: "anywhere" }}>
        <Text span fw={600}>
          SHA-256:
        </Text>{" "}
        <Code>{checksum}</Code>
      </Text>
      <Text size="xs" c="dimmed">
        This shows where to look. It can miss code that was written to hide, so
        also check that the file comes from its author.
      </Text>
    </Stack>
  );
}

/** What the code of an .apworld could do, for the admin to decide about it. */
export function ApworldReportView({ id }: { id: string }): ReactElement {
  const { data, error } = useApi<ApworldReport>(`/apworlds/${id}/report`);
  if (error !== null) return <Alert color="red">{error}</Alert>;
  if (data === null)
    return <Loader size="sm" aria-label="Loading the report" />;
  return <ReportDetails report={data} />;
}
