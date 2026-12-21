"use client";

import { Button, Table } from "@mantine/core";
import { useState, type ReactElement } from "react";

/** Some games have thousands of rows, too many to draw at once. */
const PAGE_SIZE: number = 200;

type PagedTableProps<T> = {
  columns: readonly string[];
  rows: readonly T[];
  renderRow: (row: T) => ReactElement;
};

/** A table that draws more rows on request. Its key decides when to restart. */
export function PagedTable<T>({
  columns,
  rows,
  renderRow,
}: PagedTableProps<T>): ReactElement {
  const [limit, setLimit] = useState<number>(PAGE_SIZE);
  return (
    <Table.ScrollContainer minWidth={600} maxHeight={560}>
      <Table stickyHeader highlightOnHover verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            {columns.map((column: string): ReactElement => (
              <Table.Th key={column}>{column}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>{rows.slice(0, limit).map(renderRow)}</Table.Tbody>
      </Table>
      {rows.length > limit && (
        <Button
          variant="default"
          fullWidth
          mt="xs"
          onClick={(): void => setLimit(limit + PAGE_SIZE)}
        >
          Show more ({rows.length - limit} left)
        </Button>
      )}
    </Table.ScrollContainer>
  );
}
