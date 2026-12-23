"use client";

import { Button, Code, CopyButton, Group } from "@mantine/core";
import type { ReactElement } from "react";

/** Text to paste somewhere else. */
export function CopyText({ value }: { value: string }): ReactElement {
  return (
    <Group gap="xs">
      <Code fz="md" style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>
        {value}
      </Code>
      <CopyButton value={value}>
        {({ copied, copy }): ReactElement => (
          <Button size="compact-sm" variant="default" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </Button>
        )}
      </CopyButton>
    </Group>
  );
}
