import { Table } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

import classes from "./card-table.module.css";

/** A column, by its name or with more about it. The styles know the first eight. */
export type Column =
  | string
  | {
      name: string;
      /** For what its cells explain themselves, such as buttons. */
      isNameHidden?: boolean;
      /** Says enough without its name, so that phones put it next to others like it. */
      isShort?: boolean;
      title?: string;
      minWidth?: number;
    };

type CardTableProps = {
  columns: readonly Column[];
  /** Below this it scrolls sideways, except on phones. */
  minWidth: number;
  /** Above this it scrolls, except on phones, where the page does. */
  maxHeight?: number | string;
  highlightOnHover?: boolean;
  /** The rows. */
  children: ReactNode;
  /** Under the rows. */
  footer?: ReactNode;
};

/** What the cells of each column show in front of them on phones. */
function getNames(columns: readonly Column[]): Record<string, string> {
  return Object.fromEntries(
    columns.flatMap((column: Column, index: number): [string, string][] => {
      const number = String(index + 1);
      if (typeof column === "string") {
        return [[`--name-${number}`, JSON.stringify(column)]];
      }
      const { name, isNameHidden, isShort } = column;
      if (!isNameHidden && !isShort) {
        return [[`--name-${number}`, JSON.stringify(name)]];
      }
      return [
        // With a unit, as the styles leave out anything else here.
        [`--name-width-${number}`, "0px"],
        ...(isShort
          ? [[`--cell-${number}`, "inline-block"] as [string, string]]
          : []),
      ];
    }),
  );
}

/** A table whose rows become cards on phones, so that nothing scrolls sideways. */
export function CardTable({
  columns,
  minWidth,
  maxHeight,
  highlightOnHover,
  children,
  footer,
}: CardTableProps): ReactElement {
  return (
    <Table.ScrollContainer
      className={classes["frame"] ?? ""}
      minWidth={minWidth}
      {...(maxHeight !== undefined && { maxHeight })}
    >
      <Table
        className={classes["table"] ?? ""}
        style={getNames(columns)}
        verticalSpacing="xs"
        stickyHeader={maxHeight !== undefined}
        {...(highlightOnHover && { highlightOnHover })}
      >
        <Table.Thead>
          <Table.Tr>
            {columns.map((column: Column): ReactElement => {
              if (typeof column === "string") {
                return <Table.Th key={column}>{column}</Table.Th>;
              }
              const { name, isNameHidden, title, minWidth: miw } = column;
              return (
                <Table.Th
                  key={name}
                  {...(title !== undefined && { title })}
                  {...(miw !== undefined && { miw })}
                  {...(isNameHidden && { "aria-label": name })}
                >
                  {isNameHidden ? null : name}
                </Table.Th>
              );
            })}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>{children}</Table.Tbody>
      </Table>
      {footer}
    </Table.ScrollContainer>
  );
}

/** For the column with the buttons of each row. */
export const ACTIONS: Column = { name: "Actions", isNameHidden: true };
