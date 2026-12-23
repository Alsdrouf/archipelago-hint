"use client";

import {
  Alert,
  Group,
  Loader,
  Pagination,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  useState,
  type ChangeEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { useApi, type ApiData } from "@/lib/use-api";

const SEARCH_DELAY_MS = 300;

type Found = { total: number; pageSize: number };

type SearchedTableProps<T extends Found> = {
  /** Where the API has it. */
  path: string;
  /** Another way to filter, which the API gets too. */
  filter?: { name: string; value: string | null; input: ReactNode };
  /** What the rows are, for one and for several. */
  nouns: readonly [string, string];
  placeholder: string;
  minWidth: number;
  /** The row with the names of the columns. */
  head: ReactNode;
  children: (found: T) => ReactNode;
  /** What stays open when the rows are gone, such as a question. */
  modal?: (reload: () => void) => ReactNode;
};

/** A table of the API that is too long to load at once. */
export function SearchedTable<T extends Found>({
  path,
  filter,
  nouns: [one, several],
  placeholder,
  minWidth,
  head,
  children,
  modal,
}: SearchedTableProps<T>): ReactElement {
  const [search, setSearch] = useState<string>("");
  const [debouncedSearch] = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const [page, setPage] = useState<number>(1);
  const filterValue: string | null = filter?.value ?? null;
  const [shownFilter, setShownFilter] = useState<string | null>(filterValue);
  // Another filter starts at the first page again.
  if (filterValue !== shownFilter) {
    setShownFilter(filterValue);
    setPage(1);
  }

  const query: string = new URLSearchParams({
    search: debouncedSearch,
    page: String(page),
    ...(filter && filterValue !== null && { [filter.name]: filterValue }),
  }).toString();
  const {
    data: found,
    error,
    reload,
  }: ApiData<T> = useApi<T>(`${path}?${query}`);
  const pages: number = found ? Math.ceil(found.total / found.pageSize) : 0;
  // The last one of the last page may be gone.
  if (found && page > Math.max(1, pages)) setPage(Math.max(1, pages));
  return (
    <Stack>
      <Group>
        <TextInput
          aria-label={`Search ${several}`}
          placeholder={placeholder}
          flex="1 1 200px"
          value={search}
          onChange={(event: ChangeEvent<HTMLInputElement>): void => {
            setSearch(event.currentTarget.value);
            setPage(1);
          }}
        />
        {filter?.input}
      </Group>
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
      {modal?.(reload)}
    </Stack>
  );
}
