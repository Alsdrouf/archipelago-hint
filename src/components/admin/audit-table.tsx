"use client";

import {
  AUDIT_PROBLEMS,
  type AuditEntry,
  type AuditResponse,
  type Rom,
} from "@api/contract";
import {
  Anchor,
  Badge,
  Group,
  Stack,
  Table,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import dynamic from "next/dynamic";
import { useMemo, useState, type ReactElement } from "react";

import { PagedTable } from "@/components/admin/paged-table";
import { NoLoader } from "@/components/part-loader";
import { QuerySearch, type QueryExample } from "@/components/query-search";
import {
  ACTIONS,
  ACTOR_COLORS,
  ACTORS,
  createAuditContext,
  toAuditQuery,
} from "@/lib/audit-query";
import { formatTime } from "@/lib/format";
import type { QueryContext } from "@/lib/hint-query";
import { useApi, type ApiData } from "@/lib/use-api";
import { useLocalQuery, useQuery, type Query } from "@/lib/use-query";

const SubjectModal = dynamic(
  () =>
    import("@/components/admin/subject-modal").then(
      ({ SubjectModal }) => SubjectModal,
    ),
  { loading: NoLoader },
);
const RomModal = dynamic(
  () => import("@/components/admin/rom-modal").then(({ RomModal }) => RomModal),
  { loading: NoLoader },
);

const REFRESH_MS: number = 15_000;

/** The search starts with it. */
const EVERYTHING: string = "what: any";
const EXAMPLES: readonly QueryExample[] = [
  { label: "Everything", query: EVERYTHING },
  { label: "Problems", query: "isProblem: true" },
  { label: "Sign-in and security", query: "about: security" },
  { label: "What players did", query: "who: player" },
];
const ROOM_EXAMPLES: readonly QueryExample[] = [
  { label: "Everything", query: EVERYTHING },
  { label: "Problems", query: "isProblem: true" },
  { label: "Commands", query: "about: commands" },
  { label: "Settings of players", query: "about: players" },
];

const WRAPPED = { overflowWrap: "anywhere" } as const;

const isAboutRom = ({ action }: AuditEntry): boolean =>
  action === "rom.add" || action === "rom.remove";

/** The ROMs that are still there. Those that were removed are known by their id. */
function findRoms({ target }: AuditEntry, roms: Rom[]): Rom[] {
  const names: string[] = target.split(", ");
  return roms.filter(
    ({ id, name, isPresent }: Rom): boolean =>
      isPresent && (id === target || name === target || names.includes(name)),
  );
}

type Subject = AuditEntry["subject"];

/** The name of what an entry is about, which leads to it while it exists. */
function Target({
  name,
  subject,
  onOpen,
}: {
  name: string;
  subject: Subject;
  onOpen: () => void;
}): ReactElement {
  if (subject === null) return <>{name}</>;
  if (subject === "deleted") {
    return (
      <Text span inherit c="dimmed" title="It was deleted">
        <del>{name}</del>
        <VisuallyHidden> (deleted)</VisuallyHidden>
      </Text>
    );
  }
  return (
    <Anchor
      component="button"
      type="button"
      inherit
      ta="left"
      style={WRAPPED}
      onClick={onOpen}
    >
      {name}
    </Anchor>
  );
}

function AuditRow({
  entry,
  subject,
  isInRoom,
  onOpen,
}: {
  entry: AuditEntry;
  subject: Subject;
  isInRoom: boolean;
  onOpen: () => void;
}): ReactElement {
  const { createdAt, count, actor, action, target, detail } = entry;
  return (
    <Table.Tr>
      <Table.Td style={{ whiteSpace: "nowrap" }}>
        {formatTime(createdAt)}
      </Table.Td>
      <Table.Td>
        <Text span inherit fw={500} c={ACTOR_COLORS[actor]}>
          {ACTORS[actor]}
        </Text>
      </Table.Td>
      <Table.Td>
        <Group gap="xs">
          {AUDIT_PROBLEMS.includes(action) ? (
            <Text span inherit c="red" fw={600}>
              {ACTIONS[action]}
            </Text>
          ) : (
            ACTIONS[action]
          )}
          {count > 1 && (
            <Badge
              variant="light"
              color="gray"
              title="How often in a row. The time is the last one."
              tt="none"
            >
              {count} times
            </Badge>
          )}
        </Group>
      </Table.Td>
      <Table.Td style={WRAPPED}>
        {!(isInRoom && action.startsWith("room.")) && (
          <Target name={target} subject={subject} onOpen={onOpen} />
        )}
        {detail !== null && (
          <Text
            size="sm"
            c="dimmed"
            style={{ whiteSpace: "pre-wrap" }}
            {...(action.endsWith(".command") && { ff: "monospace" })}
          >
            {detail}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function AuditRows({
  entries,
  isInRoom,
}: {
  entries: AuditEntry[];
  isInRoom: boolean;
}): ReactElement {
  const [shown, setShown] = useState<AuditEntry | null>(null);
  const { data: roms }: ApiData<Rom[]> = useApi<Rom[]>(
    entries.some(isAboutRom) ? "/roms" : null,
  );
  function getSubject(entry: AuditEntry): Subject {
    if (!isAboutRom(entry)) return entry.subject;
    if (roms === null) return null;
    return findRoms(entry, roms).length > 0 ? "there" : "deleted";
  }
  return (
    <>
      {entries.map((entry: AuditEntry): ReactElement => (
        <AuditRow
          key={entry.id}
          entry={entry}
          subject={getSubject(entry)}
          isInRoom={isInRoom}
          onOpen={(): void => setShown(entry)}
        />
      ))}
      {shown !== null &&
        (isAboutRom(shown) ? (
          <RomModal
            title={shown.target}
            roms={findRoms(shown, roms ?? [])}
            onClose={(): void => setShown(null)}
          />
        ) : (
          <SubjectModal entry={shown} onClose={(): void => setShown(null)} />
        ))}
    </>
  );
}

type LogsProps = {
  /** Where the API has them. */
  path: string;
  query: Query;
  context: QueryContext;
  isInRoom: boolean;
};

function Logs({ path, query, context, isInRoom }: LogsProps): ReactElement {
  const { appliedText } = query;
  const wanted: string = useMemo(
    (): string => toAuditQuery(appliedText, context),
    [appliedText, context],
  );
  return (
    <Stack>
      <QuerySearch
        kind="logs"
        query={query}
        context={context}
        placeholder="Type a name, or a filter such as who: admin"
        examples={isInRoom ? ROOM_EXAMPLES : EXAMPLES}
      />
      <PagedTable<AuditResponse>
        path={path}
        query={wanted}
        nouns={["entry", "entries"]}
        minWidth={640}
        refreshMs={REFRESH_MS}
        head={
          <Table.Tr>
            <Table.Th>When</Table.Th>
            <Table.Th>Who</Table.Th>
            <Table.Th>What</Table.Th>
            <Table.Th>Details</Table.Th>
          </Table.Tr>
        }
      >
        {({ entries }: AuditResponse): ReactElement => (
          <AuditRows entries={entries} isInRoom={isInRoom} />
        )}
      </PagedTable>
    </Stack>
  );
}

const WEBSITE_CONTEXT: QueryContext = createAuditContext(false);

/** Everything that happened on the website. */
export function WebsiteLogs(): ReactElement {
  const query: Query = useQuery("logs", EVERYTHING, WEBSITE_CONTEXT);
  return (
    <Logs
      path="/audit"
      query={query}
      context={WEBSITE_CONTEXT}
      isInRoom={false}
    />
  );
}

/** What happened in one room, with the commands of its players. */
export function RoomLogs({
  roomId,
  players,
}: {
  roomId: string;
  /** To suggest their names. */
  players: readonly string[];
}): ReactElement {
  // The players come with new data all the time, but rarely change.
  const names: string = JSON.stringify(players);
  const context: QueryContext = useMemo(
    (): QueryContext => createAuditContext(true, JSON.parse(names) as string[]),
    [names],
  );
  const query: Query = useLocalQuery(EVERYTHING, context);
  return (
    <Logs
      path={`/audit/rooms/${roomId}`}
      query={query}
      context={context}
      isInRoom
    />
  );
}
