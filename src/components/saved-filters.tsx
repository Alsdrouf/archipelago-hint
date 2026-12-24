"use client";

import {
  Button,
  CloseIcon,
  Group,
  Popover,
  Stack,
  TextInput,
} from "@mantine/core";
import {
  useEffect,
  useState,
  type ChangeEvent,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import {
  followOtherTabs,
  isSameName,
  useSavedFilters,
  type FilterKind,
  type SavedFilter,
} from "@/lib/saved-filters";

type SavedFiltersProps = {
  kind: FilterKind;
  query: string;
  /** Whether the query is worth saving: complete, and not a built-in one. */
  canSave: boolean;
  onPick: (query: string) => void;
};

/** The user's own filters as buttons, and one to save the current search. */
export function SavedFilters({
  kind,
  query,
  canSave,
  onPick,
}: SavedFiltersProps): ReactElement {
  const { filters, save, remove } = useSavedFilters();
  const [opened, setOpened] = useState<boolean>(false);
  const [name, setName] = useState<string>("");
  const saved: readonly SavedFilter[] = filters[kind];
  const trimmedName: string = name.trim();
  const replaced: SavedFilter | undefined = saved.find(
    (filter: SavedFilter): boolean => isSameName(filter.name, trimmedName),
  );
  const isSaved: boolean = saved.some(
    (filter: SavedFilter): boolean => filter.query === query.trim(),
  );

  useEffect(followOtherTabs, []);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    // The search can be inside another form, which must not be sent too.
    event.stopPropagation();
    if (!trimmedName) return;
    save(kind, { name: trimmedName, query: query.trim() });
    setOpened(false);
  }

  return (
    <>
      {saved.map((filter: SavedFilter): ReactElement => {
        const isActive: boolean = filter.query === query.trim();
        const variant: string = isActive ? "light" : "default";
        return (
          <Button.Group key={filter.name}>
            <Button
              size="compact-xs"
              variant={variant}
              aria-pressed={isActive}
              title={filter.query}
              onClick={(): void => onPick(filter.query)}
            >
              {filter.name}
            </Button>
            <Button
              size="compact-xs"
              variant={variant}
              px={4}
              aria-label={`Remove the saved filter ${filter.name}`}
              onClick={(): void => remove(kind, filter.name)}
            >
              <CloseIcon size="12" />
            </Button>
          </Button.Group>
        );
      })}
      {canSave && !isSaved && (
        <Popover opened={opened} onChange={setOpened} trapFocus withArrow>
          <Popover.Target>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={(): void => {
                setName("");
                setOpened(!opened);
              }}
            >
              Save filter
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <form onSubmit={handleSubmit}>
              <Stack gap="xs">
                <TextInput
                  data-autofocus
                  size="xs"
                  label="Name"
                  description={
                    replaced && `Replaces your filter "${replaced.name}".`
                  }
                  maxLength={40}
                  autoComplete="off"
                  value={name}
                  onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                    setName(event.currentTarget.value)
                  }
                />
                <Group justify="flex-end">
                  <Button type="submit" size="xs" disabled={!trimmedName}>
                    {replaced ? "Replace" : "Save"}
                  </Button>
                </Group>
              </Stack>
            </form>
          </Popover.Dropdown>
        </Popover>
      )}
    </>
  );
}
