"use client";

import { Button, Checkbox, Group, Modal, Stack, Text } from "@mantine/core";
import type { Client } from "archipelago.js";
import dynamic from "next/dynamic";
import { Fragment, type ChangeEvent, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { HintSummary } from "@/components/hint-summary";
import { PartLoader } from "@/components/part-loader";
import { isWantedBy } from "@/components/priority-button";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintId, RoomHint } from "@/lib/hint-store";
import type { LinkedHints } from "@/lib/use-linked-hints";

const HintChain = dynamic(
  () => import("@/components/hint-chain").then(({ HintChain }) => HintChain),
  { loading: PartLoader },
);

type HintNeedsModalProps = {
  client: Client;
  hintId: HintId | null;
  room: LinkedHints;
  self: { slot: number };
  /** Opens another hint from the small map. */
  onPick: (id: HintId) => void;
  onClose: () => void;
};

export function HintNeedsModal({
  client,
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
    <Modal.Stack>
      <Modal
        stackId="hint-details"
        opened={hint !== undefined}
        onClose={onClose}
        title="Hint details"
        size={900}
      >
        {hint && (
          <Stack key={hint.id}>
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <Text size="sm">
                <HintSummary hint={hint} self={self} />
              </Text>
              <HintStateBadge state={hint.state} />
            </Group>
            <HintChain
              client={client}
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
              Needs are on the left, unlocks on the right. You can also drag
              from a card&apos;s dot to another card or an empty spot, and drag
              cards to move them.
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
            {hint.missing.length > 0 && (
              <Text size="sm">
                Blocked until you receive{" "}
                {hint.missing.map(
                  (item: string, index: number): ReactElement => (
                    <Fragment key={item}>
                      {index > 0 && " and "}
                      <ColoredPart kind="progression" text={item} />
                    </Fragment>
                  ),
                )}
                .
              </Text>
            )}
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
              Everyone using this app in the room sees these links and
              priorities.
            </Text>
            <Button onClick={onClose}>Done</Button>
          </Stack>
        )}
      </Modal>
    </Modal.Stack>
  );
}
