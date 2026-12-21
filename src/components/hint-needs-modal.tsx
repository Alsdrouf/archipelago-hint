"use client";

import { Button, Checkbox, Group, Modal, Stack, Text } from "@mantine/core";
import { Fragment, type ChangeEvent, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintChain } from "@/components/hint-chain";
import { HintStateBadge } from "@/components/hint-state-badge";
import { isWantedBy } from "@/components/priority-button";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintId, RoomHint } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";
import type { LinkedHints } from "@/lib/use-linked-hints";

type HintNeedsModalProps = {
  hintId: HintId | null;
  room: LinkedHints;
  self: { slot: number };
  /** Opens another hint from the small map. */
  onPick: (id: HintId) => void;
  onClose: () => void;
};

export function HintNeedsModal({
  hintId,
  room,
  self,
  onPick,
  onClose,
}: HintNeedsModalProps): ReactElement {
  const { linked, needs, ruleNeeds }: LinkedHints = room;
  const hint: LinkedHint | undefined = linked.find(
    ({ id }: LinkedHint): boolean => id === hintId,
  );
  const isRule = (need: RoomHint): boolean =>
    !!hint && (ruleNeeds[hint.id]?.includes(need.id) ?? false);
  const rules: RoomHint[] = hint?.needs.filter(isRule) ?? [];

  return (
    <Modal
      opened={hint !== undefined}
      onClose={onClose}
      title="Hint details"
      size={900}
    >
      {hint && (
        <Stack key={hint.id}>
          <Group justify="space-between" align="flex-start" wrap="nowrap">
            <Text size="sm">
              <ColoredPart kind={hint.kind} text={hint.item} /> for{" "}
              <ColoredPart
                {...playerPart(hint.receiver, self, hint.receiver.name)}
              />{" "}
              is at <ColoredPart kind="location" text={hint.location} /> in{" "}
              <ColoredPart
                {...playerPart(hint.finder, self, hint.finder.name)}
              />
              &apos;s world.
            </Text>
            <HintStateBadge state={hint.state} />
          </Group>
          <HintChain
            hint={hint}
            hints={linked}
            needs={needs}
            ruleNeeds={ruleNeeds}
            self={self}
            onOpen={({ id }: LinkedHint): void => onPick(id)}
            onLink={room.link}
            onUnlink={room.unlink}
          />
          <Text size="xs" c="dimmed">
            Needs are on the left, unlocks on the right. You can also drag from
            a card&apos;s dot to another card or an empty spot, and drag cards
            to move them.
          </Text>
          <Checkbox
            label="Priority for me"
            description={
              hint.wantedBy.length > 0
                ? `Wanted by ${hint.wantedBy
                    .map((player: { name: string }): string => player.name)
                    .join(", ")}`
                : undefined
            }
            checked={isWantedBy(hint, self.slot)}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              room.setPriority(hint, event.currentTarget.checked)
            }
          />
          {rules.length > 0 && (
            <Text size="sm">
              {hint.finder.game}&apos;s rules require{" "}
              {rules.map((need: RoomHint, index: number): ReactElement => (
                <Fragment key={need.id}>
                  {index > 0 && " and "}
                  <ColoredPart kind={need.kind} text={need.item} />
                  {need.found && " (found)"}
                </Fragment>
              ))}
              .
            </Text>
          )}
          <Text size="xs" c="dimmed">
            Everyone using this app in the room sees these links and priorities.
          </Text>
          <Button onClick={onClose}>Done</Button>
        </Stack>
      )}
    </Modal>
  );
}
