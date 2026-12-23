"use client";

import {
  Alert,
  Group,
  Loader,
  Pagination,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useState, type ReactElement, type ReactNode } from "react";

import { useApi, type ApiData } from "@/lib/use-api";

const SEARCH_DELAY_MS = 300;

type Found = { total: number; pageSize: number };

type PagedTableProps<T extends Found> = {
  /** Where the API has it. */
  path: string;
  /** What to look for, as the API wants it. */
  query: string;
  /** What the rows are, for one and for several. */
  nouns: readonly [string, string];
  minWidth: number;
  /** How often to look for new ones. */
  refreshMs?: number;
  /** The row with the names of the columns. */
  head: ReactNode;
  children: (found: T) => ReactNode;
};

/** A table of the API that is too long to load at once. */
export function PagedTable<T extends Found>({
  path,
  query,
  nouns: [one, several],
  minWidth,
  refreshMs,
  head,
  children,
}: PagedTableProps<T>): ReactElement {
  const [page, setPage] = useState<number>(1);
  const [shownQuery, setShownQuery] = useState<string>(query);
  // Another search starts at the first page again.
  if (query !== shownQuery) {
    setShownQuery(query);
    setPage(1);
  }
  const [debouncedQuery] = useDebouncedValue(query, SEARCH_DELAY_MS);

  const parameters: string = new URLSearchParams({
    query: debouncedQuery,
    page: String(page),
  }).toString();
  const { data: found, error }: ApiData<T> = useApi<T>(
    `${path}?${parameters}`,
    refreshMs,
  );
  const pages: number = found ? Math.ceil(found.total / found.pageSize) : 0;
  // The last one of the last page may be gone.
  if (found && page > Math.max(1, pages)) setPage(Math.max(1, pages));
  return (
    <Stack>
      {error !== null && (
        <Alert color="red" title={`Couldn't load the ${several}`}>
          {error}
        </Alert>
      )}
      {found === null && error === null && (
        <Loader size="sm" aria-label={`Loading ${several}`} />
      )}
      {found?.total === 0 && (
        <Text size="sm" c="dimmed" py="xl" ta="center">
          No {several} match this search.
        </Text>
      )}
      {found !== null && found.total > 0 && (
        <Table.ScrollContainer minWidth={minWidth}>
          <Table verticalSpacing="xs">
            <Table.Thead>{head}</Table.Thead>
            <Table.Tbody>{children(found)}</Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      {found !== null && (
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {found.total} {found.total === 1 ? one : several}
          </Text>
          {pages > 1 && (
            <Pagination
              size="sm"
              total={pages}
              value={page}
              onChange={setPage}
            />
          )}
        </Group>
      )}
    </Stack>
  );
}
