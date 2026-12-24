import type { GameForm, GameOption, OptionKeys } from "@api/contract";
import {
  ActionIcon,
  Autocomplete,
  Button,
  Group,
  MultiSelect,
  NumberInput,
  Select,
  Slider,
  Spoiler,
  Stack,
  TagsInput,
  Text,
  TextInput,
} from "@mantine/core";
import {
  memo,
  useState,
  type ChangeEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { labelNumber, RANDOM_LABELS } from "@/lib/describe-option";
import { readOption, type OptionValue } from "@/lib/game-yaml";
import { useMoreOptions, type MoreOptions } from "@/lib/use-more-options";

type Names = Pick<GameForm, "items" | "locations">;

/** Of the options that have one value. */
type SingleValue = boolean | number | string;

type FieldProps<Type extends GameOption["type"], Value> = {
  option: Extract<GameOption, { type: Type }>;
  value: Value;
  onChange: (value: OptionValue) => void;
};

function toKeys(keys: OptionKeys, names: Names): string[] | null {
  return typeof keys === "string" ? names[keys] : keys;
}

const RANDOM = { value: "random", label: "Random" } as const;

function ToggleField({
  option,
  value,
  onChange,
}: FieldProps<"toggle", SingleValue>): ReactElement {
  return (
    <Select
      aria-label={option.name}
      allowDeselect={false}
      data={[
        { value: "true", label: "Yes" },
        { value: "false", label: "No" },
        RANDOM,
      ]}
      value={String(value)}
      onChange={(next: string | null): void =>
        onChange(next === "random" ? next : next === "true")
      }
    />
  );
}

function ChoiceField({
  option,
  value,
  onChange,
}: FieldProps<"choice", SingleValue>): ReactElement {
  const text = String(value);
  const known = option.choices.find(
    (choice): boolean => choice.value.toLowerCase() === text.toLowerCase(),
  );
  if (option.allowsText) {
    return (
      <Autocomplete
        aria-label={option.name}
        data={[...option.choices.map((choice) => choice.value), "random"]}
        value={text}
        onChange={onChange}
      />
    );
  }
  return (
    <Select
      aria-label={option.name}
      allowDeselect={false}
      searchable={option.choices.length > 8}
      data={[
        ...option.choices,
        RANDOM,
        // Such as a part of the numbers behind the choices.
        ...(known || text === "random" ? [] : [{ value: text, label: text }]),
      ]}
      value={known?.value ?? text}
      onChange={(next: string | null): void => {
        if (next !== null) onChange(next);
      }}
    />
  );
}

/** A number with a slider. Only tells when the slider is let go. */
function NumberField({
  option,
  value,
  onChange,
}: FieldProps<"range", number>): ReactElement {
  const [dragged, setDragged] = useState<number | null>(null);
  const shown: number = dragged ?? value;
  return (
    <Group flex={1} miw={220} wrap="nowrap">
      <Slider
        flex={1}
        label={null}
        thumbLabel={option.name}
        min={option.min}
        max={option.max}
        value={shown}
        onChange={setDragged}
        onChangeEnd={(next: number): void => {
          setDragged(null);
          onChange(next);
        }}
      />
      <NumberInput
        w={100}
        aria-label={option.name}
        min={option.min}
        max={option.max}
        allowDecimal={false}
        value={shown}
        onChange={(next: number | string): void => {
          if (typeof next === "number") onChange(next);
        }}
      />
    </Group>
  );
}

function RangeField({
  option,
  value,
  onChange,
}: FieldProps<"range", SingleValue>): ReactElement {
  const isNumber: boolean = typeof value === "number";
  const text = String(value);
  const names: string[] = option.names.map(({ name }): string => name);
  return (
    <Group>
      <Select
        w={180}
        aria-label={`How to set ${option.name}`}
        allowDeselect={false}
        data={[
          { value: "", label: "Number" },
          ...Object.entries(RANDOM_LABELS).map(([known, label]) => ({
            value: known,
            label,
          })),
          ...option.names
            .filter(({ name }): boolean => !name.startsWith("random"))
            .map(({ name, number }) => ({
              value: name,
              label: labelNumber(name, number),
            })),
          // Such as random-range-1-5.
          ...(isNumber || text.startsWith("random") || names.includes(text)
            ? []
            : [{ value: text, label: text }]),
          ...(/^random-(?!low$|high$)/.test(text)
            ? [{ value: text, label: text }]
            : []),
        ]}
        value={isNumber ? "" : text}
        onChange={(next: string | null): void => {
          if (next === null) return;
          const usual: number =
            typeof option.default === "number" ? option.default : option.min;
          onChange(next === "" ? usual : next);
        }}
      />
      {typeof value === "number" && (
        <NumberField option={option} value={value} onChange={onChange} />
      )}
    </Group>
  );
}

function SetField({
  option,
  value,
  keys,
  onChange,
}: FieldProps<"set", string[]> & { keys: string[] | null }): ReactElement {
  const [search, setSearch] = useState<string>("");
  const more: MoreOptions = useMoreOptions(search);
  const shared = {
    "aria-label": option.name,
    value,
    onChange,
    clearable: true,
  } as const;
  if (keys === null) {
    return <TagsInput {...shared} placeholder="Type one and press Enter" />;
  }
  return (
    <MultiSelect
      {...shared}
      data={[...new Set<string>([...keys, ...value])]}
      limit={more.limit}
      scrollAreaProps={more.scrollAreaProps}
      onDropdownOpen={more.reset}
      onDropdownClose={more.reset}
      searchable
      searchValue={search}
      onSearchChange={setSearch}
      hidePickedOptions
      nothingFoundMessage="Nothing found"
      {...(value.length === 0 && { placeholder: "None" })}
    />
  );
}

function CounterField({
  option,
  value,
  keys,
  onChange,
}: FieldProps<"counter", Record<string, number>> & {
  keys: string[] | null;
}): ReactElement {
  const [search, setSearch] = useState<string>("");
  const more: MoreOptions = useMoreOptions(search);
  function add(key: string): void {
    onChange({ ...value, [key]: Math.max(1, option.min ?? 1) });
    setSearch("");
  }
  return (
    <Stack gap="xs">
      {Object.entries(value).map(
        ([key, count]: [string, number]): ReactElement => (
          <Group key={key} gap="xs" wrap="nowrap">
            <Text size="sm" flex={1} style={{ overflowWrap: "anywhere" }}>
              {key}
            </Text>
            <NumberInput
              w={100}
              aria-label={`${option.name}: ${key}`}
              allowDecimal={false}
              {...(option.min !== null && { min: option.min })}
              {...(option.max !== null && { max: option.max })}
              value={count}
              onChange={(next: number | string): void => {
                if (typeof next === "number") {
                  onChange({ ...value, [key]: next });
                }
              }}
            />
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={`Remove ${key}`}
              onClick={(): void =>
                onChange(
                  Object.fromEntries(
                    Object.entries(value).filter(
                      ([other]: [string, number]): boolean => other !== key,
                    ),
                  ),
                )
              }
            >
              ×
            </ActionIcon>
          </Group>
        ),
      )}
      {keys === null ? (
        <Group gap="xs">
          <TextInput
            flex={1}
            aria-label={`Add to ${option.name}`}
            value={search}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setSearch(event.currentTarget.value)
            }
          />
          <Button
            variant="default"
            disabled={search.trim() === ""}
            onClick={(): void => add(search.trim())}
          >
            Add
          </Button>
        </Group>
      ) : (
        <Select
          aria-label={`Add to ${option.name}`}
          placeholder="Add"
          searchable
          limit={more.limit}
          scrollAreaProps={more.scrollAreaProps}
          onDropdownOpen={more.reset}
          onDropdownClose={more.reset}
          nothingFoundMessage="Nothing found"
          data={[...new Set<string>(keys)].filter(
            (key: string): boolean => !(key in value),
          )}
          value={null}
          searchValue={search}
          onSearchChange={setSearch}
          onChange={(key: string | null): void => {
            if (key !== null) add(key);
          }}
        />
      )}
    </Stack>
  );
}

type OptionFieldProps = {
  option: GameOption;
  /** As it is in the YAML. Undefined when it isn't there. */
  raw: unknown;
  names: Names;
  /** Undefined makes it as usual again. */
  onChange: (key: string, value: OptionValue | undefined) => void;
};

function renderField(
  option: GameOption,
  value: OptionValue,
  names: Names,
  onChange: (value: OptionValue) => void,
): ReactNode {
  const single = value as SingleValue;
  switch (option.type) {
    case "toggle":
      return <ToggleField option={option} value={single} onChange={onChange} />;
    case "choice":
      return <ChoiceField option={option} value={single} onChange={onChange} />;
    case "range":
      return <RangeField option={option} value={single} onChange={onChange} />;
    case "text":
      return (
        <TextInput
          aria-label={option.name}
          value={String(single)}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            onChange(event.currentTarget.value)
          }
        />
      );
    case "set":
      return (
        <SetField
          option={option}
          value={value as string[]}
          keys={toKeys(option.keys, names)}
          onChange={onChange}
        />
      );
    case "counter":
      return (
        <CounterField
          option={option}
          value={value as Record<string, number>}
          keys={toKeys(option.keys, names)}
          onChange={onChange}
        />
      );
    case "other":
      return null;
  }
}

/** What an option means. Long ones open with a click. */
export function OptionDescription({
  text,
}: {
  text: string;
}): ReactElement | null {
  if (text === "") return null;
  return (
    <Spoiler
      maxHeight={34} // Two lines.
      showLabel="More"
      hideLabel="Less"
      styles={{ control: { fontSize: "var(--mantine-font-size-xs)" } }}
    >
      <Text size="xs" c="dimmed" style={{ whiteSpace: "pre-line" }}>
        {text}
      </Text>
    </Spoiler>
  );
}

/** One option of a game, with what it means. */
export const OptionField = memo(function OptionField({
  option,
  raw,
  names,
  onChange,
}: OptionFieldProps): ReactElement {
  const value: OptionValue | null = readOption(option, raw);
  return (
    <Stack gap={6}>
      <Group justify="space-between" gap="xs" mih={26}>
        <Text size="sm" fw={600}>
          {option.name}
        </Text>
        {raw !== undefined && option.type !== "other" && (
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            aria-label={`Reset ${option.name}`}
            onClick={(): void => onChange(option.key, undefined)}
          >
            Reset
          </Button>
        )}
      </Group>
      <OptionDescription text={option.description} />
      {value === null ? (
        <Text size="sm" fs="italic" c="dimmed">
          {option.type === "other"
            ? `Only in the YAML, as "${option.key}".`
            : "Set in the YAML, to something that this form can't show."}
        </Text>
      ) : (
        renderField(option, value, names, (next: OptionValue): void =>
          onChange(option.key, next),
        )
      )}
    </Stack>
  );
});
