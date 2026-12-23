import type { PreviousRoom } from "@api/contract";
import { Radio, Stack } from "@mantine/core";
import type { ReactElement } from "react";

type PreviousChoiceProps = {
  /** Of the room that another one takes the place of. */
  name: string;
  value: PreviousRoom | null;
  disabled?: boolean;
  onChange: (value: PreviousRoom) => void;
};

/** Whether the previous game is kept for later or deleted. */
export function PreviousChoice({
  name,
  value,
  disabled = false,
  onChange,
}: PreviousChoiceProps): ReactElement {
  return (
    <Radio.Group<PreviousRoom>
      label={`What happens to “${name}”?`}
      description="Only one game can be played at a time."
      value={value}
      onChange={onChange}
    >
      <Stack gap="xs" mt="xs">
        <Radio
          value="keep"
          disabled={disabled}
          label="Keep it"
          description="It stops, and you can go back to it later."
        />
        <Radio
          value="delete"
          disabled={disabled}
          label="Delete it"
          description="Its progress and backups are gone for good."
        />
      </Stack>
    </Radio.Group>
  );
}
