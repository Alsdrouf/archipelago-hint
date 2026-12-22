import type { RoomFile } from "@api/contract";
import { Anchor, Stack, Text } from "@mantine/core";
import type { ReactElement } from "react";

import { formatBytes } from "@/lib/format";

/** Links that download files of a room. */
export function RoomFiles({
  roomId,
  files,
}: {
  roomId: string;
  files: RoomFile[];
}): ReactElement {
  return (
    <Stack gap={4}>
      {files.map(({ name, size }: RoomFile): ReactElement => (
        <Text key={name} size="sm" style={{ overflowWrap: "anywhere" }}>
          <Anchor
            href={`/api/rooms/${roomId}/files/${encodeURIComponent(name)}`}
            download={name}
            inherit
          >
            {name}
          </Anchor>{" "}
          <Text span size="xs" c="dimmed">
            {formatBytes(size)}
          </Text>
        </Text>
      ))}
    </Stack>
  );
}
