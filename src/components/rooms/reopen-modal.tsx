"use client";

import type { PreviousRoom, RoomDetails, RoomReopening } from "@api/contract";
import { useState, type ReactElement } from "react";

import { ConfirmModal } from "@/components/confirm-modal";
import { PreviousChoice } from "@/components/rooms/previous-choice";
import { callApi } from "@/lib/api";

type ReopenModalProps = {
  room: RoomDetails;
  onClose: () => void;
  onDone: () => void;
};

/** Goes back to the lobby, with the settings that the players already have. */
export function ReopenModal({
  room: { id, name },
  onClose,
  onDone,
}: ReopenModalProps): ReactElement {
  const [previous, setPrevious] = useState<PreviousRoom>("delete");
  const isRisky: boolean = previous === "delete";
  return (
    <ConfirmModal
      confirmation={{
        title: "Go back to the lobby?",
        text: "Players, their settings and the room's settings stay as they are. Whoever wants to can then change their game, and you make a new one. Everyone starts it from the beginning, and has to download their file again.",
        button: isRisky ? "Delete and go back" : "Go back",
        isRisky,
      }}
      onConfirm={async (): Promise<void> => {
        const body: RoomReopening = { previous };
        await callApi("POST", `/rooms/${id}/lobby`, { body });
        onDone();
      }}
      onClose={onClose}
    >
      <PreviousChoice
        name={`${name}, as it is now`}
        value={previous}
        onChange={setPrevious}
      />
    </ConfirmModal>
  );
}
