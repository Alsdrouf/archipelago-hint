import { Table } from "@mantine/core";
import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from "react";

/** Leaves out clicks on the row's own buttons and drags that select text. */
function isRowClick(event: MouseEvent<HTMLElement>): boolean {
  const isButton: boolean =
    event.target instanceof Element && event.target.closest("button") !== null;
  return !isButton && !window.getSelection()?.toString();
}

type ClickableRowProps = {
  /** Without this, it is an ordinary row. */
  onOpen?: () => void;
  children: ReactNode;
};

/** A table row that opens something with a click, Enter or Space. */
export function ClickableRow({
  onOpen,
  children,
}: ClickableRowProps): ReactElement {
  if (!onOpen) return <Table.Tr>{children}</Table.Tr>;
  return (
    <Table.Tr
      style={{ cursor: "pointer" }}
      tabIndex={0}
      onKeyDown={(event: KeyboardEvent<HTMLElement>): void => {
        // Keys pressed on a button in the row are not for the row.
        if (event.target !== event.currentTarget) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onOpen();
      }}
      onClick={(event: MouseEvent<HTMLElement>): void => {
        if (isRowClick(event)) onOpen();
      }}
    >
      {children}
    </Table.Tr>
  );
}
