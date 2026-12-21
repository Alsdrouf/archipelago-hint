"use client";

import {
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  Stack,
  Text,
  type ComboboxItem,
} from "@mantine/core";
import { Fragment, type ChangeEvent, type ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import { HintStateBadge } from "@/components/hint-state-badge";
import { isWantedBy } from "@/components/priority-button";
import { getCandidates, type LinkedHint } from "@/lib/hint-links";
import type { HintId, HintNeeds, RoomHint } from "@/lib/hint-store";
import { playerPart } from "@/lib/server-feed";

type HintNeedsModalProps = {
  hint: LinkedHint | null;
  hints: readonly LinkedHint[];
  needs: HintNeeds;
  /** Links that come from the game's rules, so they can't be removed. */
  ruleNeeds: HintNeeds;
  self: { slot: number };
  onChange: (id: HintId, needs: readonly HintId[]) => void;
  onPriority: (hint: RoomHint, wanted: boolean) => void;
  onClose: () => void;
};

export function HintNeedsModal({
  hint,
  hints,
  needs,
  ruleNeeds,
  self,
  onChange,
  onPriority,
  onClose,
}: HintNeedsModalProps): ReactElement {
  const isRule = (need: RoomHint): boolean =>
    !!hint && (ruleNeeds[hint.id]?.includes(need.id) ?? false);
  const rules: RoomHint[] = hint?.needs.filter(isRule) ?? [];
  const marked: RoomHint[] =
    hint?.needs.filter((need: RoomHint): boolean => !isRule(need)) ?? [];
  const options: ComboboxItem[] = hint
    ? getCandidates(hint, hints, needs)
        .filter((other: RoomHint): boolean => !isRule(other))
        .map((other: RoomHint): ComboboxItem => ({
          value: other.id,
          label: `${other.item} (${other.location}, ${other.finder.name}'s world)${
            other.found ? " – found" : ""
          }`,
        }))
    : [];

  return (
    <Modal opened={hint !== null} onClose={onClose} title="Hint details">
      {hint && (
        <Stack>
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
              onPriority(hint, event.currentTarget.checked)
            }
          />
          {rules.length > 0 && (
            <Text size="sm">
              {hint.finder.game}&apos;s rules require{" "}
              {rules.map(
                (need: RoomHint, index: number): ReactElement => (
                  <Fragment key={need.id}>
                    {index > 0 && " and "}
                    <ColoredPart kind={need.kind} text={need.item} />
                    {need.found && " (found)"}
                  </Fragment>
                ),
              )}
              .
            </Text>
          )}
          {options.length > 0 ? (
            <MultiSelect
              label={
                rules.length > 0 ? "Also needs" : "Needs these hints first"
              }
              description={`Only items going to ${hint.finder.name} are listed, because ${hint.finder.name} has to reach the location.`}
              placeholder={marked.length === 0 ? "Pick hints" : undefined}
              data={options}
              value={marked.map((need: RoomHint): HintId => need.id)}
              onChange={(value: string[]): void => onChange(hint.id, value)}
              searchable
              clearable
              hidePickedOptions
              nothingFoundMessage="No matching hint"
            />
          ) : (
            <Text size="sm" c="dimmed">
              There is no {rules.length > 0 ? "other " : ""}hint to pick yet.
              Hints for items going to {hint.finder.name} will show up here.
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
