"use client";

import {
  Button,
  Checkbox,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import type { Client } from "archipelago.js";
import dynamic from "next/dynamic";
import { Fragment, useMemo, type ChangeEvent, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { HintSummary } from "@/components/hint-summary";
import { PartLoader } from "@/components/part-loader";
import { isWantedBy } from "@/components/priority-button";
import type { LinkedHint } from "@/lib/hint-links";
import type { HintId, RoomHint } from "@/lib/hint-store";
import { usePastLinks } from "@/lib/saved-switch";
import {
  linkReceived,
  type HintLinks,
  type LinkedHints,
} from "@/lib/use-linked-hints";

const HintChain = dynamic(
  () => import("@/components/hint-chain").then(({ HintChain }) => HintChain),
  { loading: PartLoader },
);

type HintNeedsModalProps = {
  client: Client;
  /** The hint, or the item received from there without one. */
  hintId: HintId | null;
  /** The one to show, when it may be neither. */
  extra?: RoomHint;
  room: LinkedHints;
  /** Slot 0 for the admin, who isn't one of the players. */
  self: { slot: number };
  /** Opens another hint from the small map. */
  onPick: (id: HintId) => void;
  onClose: () => void;
};

export function HintNeedsModal({
  client,
  hintId,
  extra,
  room,
  self,
  onPick,
  onClose,
}: HintNeedsModalProps): ReactElement {
  const { isOn: withPast, setIsOn: setWithPast } = usePastLinks();
  const { hints, linked: roomLinked, needs: roomNeeds }: LinkedHints = room;
  const needsReceived: boolean =
    hintId !== null &&
    (withPast || !hints.some(({ id }: RoomHint): boolean => id === hintId));
  const received: HintLinks | null = useMemo(
    (): HintLinks | null =>
      needsReceived
        ? linkReceived(
            client,
            { hints, linked: roomLinked, needs: roomNeeds },
            extra,
          )
        : null,
    [client, needsReceived, hints, roomLinked, roomNeeds, extra],
  );
  const { linked, needs, ruleNeeds }: HintLinks = received ?? room;
  const hint: LinkedHint | undefined = linked.find(
    ({ id }: LinkedHint): boolean => id === hintId,
  );
  const isRule = (need: RoomHint): boolean =>
    !!hint && (ruleNeeds[hint.id]?.includes(need.id) ?? false);
  const isPlayer: boolean = self.slot !== 0;
  const wantedBy: string | undefined =
    hint && hint.wantedBy.length > 0
      ? `Wanted by ${hint.wantedBy
          .map((player: { name: string }): string => player.name)
          .join(", ")}`
      : undefined;
  const rules: RoomHint[] = hint?.needs.filter(isRule) ?? [];

  return (
    <Modal.Stack>
      <Modal
        stackId="hint-details"
        opened={hint !== undefined}
        onClose={onClose}
        title="Details"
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
            <Switch
              size="xs"
              label="Show what was already found and unlocked"
              checked={withPast}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setWithPast(event.currentTarget.checked)
              }
            />
            <HintChain
              // Cards that were moved would be in the way of the new ones.
              key={String(withPast)}
              withPast={withPast}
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
            {!hint.found && !isPlayer && wantedBy !== undefined && (
              <Text size="sm">{wantedBy}.</Text>
            )}
            {!hint.found && isPlayer && (
              <Checkbox
                label="Priority for me"
                description={wantedBy}
                checked={isWantedBy(hint, self.slot)}
                onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                  room.setPriority(hint, event.currentTarget.checked)
                }
              />
            )}
            {hint.missing.length > 0 && (
              <Text size="sm">
                Blocked until{" "}
                {isPlayer ? "you receive" : `${hint.finder.name} receives`}{" "}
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
              Everyone using this app in the room sees these links
              {!hint.found && " and priorities"}.
            </Text>
            <Button onClick={onClose}>Done</Button>
          </Stack>
        )}
      </Modal>
    </Modal.Stack>
  );
}
