"use client";

import { Button } from "@mantine/core";
import { useState, type ReactElement } from "react";

import { CardTable, type Column } from "@/components/card-table";

/** Some games have thousands of rows, too many to draw at once. */
const PAGE_SIZE: number = 200;

type PagedTableProps<T> = {
  columns: readonly Column[];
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
    <CardTable
      columns={columns}
      minWidth={600}
      maxHeight={560}
      highlightOnHover
      footer={
        rows.length > limit && (
          <Button
            variant="default"
            fullWidth
            mt="xs"
            onClick={(): void => setLimit(limit + PAGE_SIZE)}
          >
            Show more ({rows.length - limit} left)
          </Button>
        )
      }
    >
      {rows.slice(0, limit).map(renderRow)}
    </CardTable>
  );
}
