"use client";

import type { Rom } from "@api/contract";
import { Anchor, Modal, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { romFileUrl } from "@/lib/api";

/** What an uploaded file is. One file can be several ROMs. */
export function RomModal({
  title,
  roms,
  onClose,
}: {
  title: string;
  roms: Rom[];
  onClose: () => void;
}): ReactElement {
  return (
    <Modal opened onClose={onClose} title={title}>
      <Stack>
        {roms.map(({ id, name, fileName, games }: Rom): ReactElement => (
          <div key={id}>
            <Text size="sm" fw={600}>
              {name}
            </Text>
            <Anchor
              size="sm"
              style={{ overflowWrap: "anywhere" }}
              href={romFileUrl(id)}
              download={fileName}
            >
              Download {fileName}
            </Anchor>
            <Text size="sm">Needed for: {games.join(", ")}</Text>
          </div>
        ))}
      </Stack>
    </Modal>
  );
}
