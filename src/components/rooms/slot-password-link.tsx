import type { RoomDetails, RoomPlayer } from "@api/contract";
import { Anchor, Text } from "@mantine/core";
import type { ReactElement } from "react";

/** A player of the lobby or of the game. */
export type SlotOwner = Pick<RoomPlayer, "name" | "isOwn" | "hasPassword">;

/**
 * Says whether a player has a password, and lets it be changed. Other browsers have to
 * enter the current one for that.
 */
export function SlotPasswordLink({
  room: { management, slotPasswords },
  player: { name, isOwn, hasPassword },
  isLocked = false,
  onChange,
}: {
  room: RoomDetails;
  player: SlotOwner;
  /** Whether nobody can change it now. */
  isLocked?: boolean;
  onChange: () => void;
}): ReactElement {
  const canChange: boolean =
    !isLocked &&
    (management !== null || (slotPasswords && (isOwn || hasPassword)));
  return (
    <>
      {hasPassword && (
        <Text size="xs" c="dimmed">
          Has a password
        </Text>
      )}
      {canChange && (
        <Anchor
          component="button"
          type="button"
          size="xs"
          aria-label={`Password of ${name}`}
          onClick={onChange}
        >
          {hasPassword ? "Change password" : "Set a password"}
        </Anchor>
      )}
    </>
  );
}
