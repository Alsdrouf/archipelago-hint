import { useEffect } from "react";

type Save = () => Promise<void>;

/** How to save each form that has changes nobody saved yet. */
const unsaved: Set<Save> = new Set<Save>();

/**
 * Lets something else save this form first, for as long as it has changes.
 * @param save Throws when it fails. Null when there is nothing to save.
 */
export function useUnsaved(save: Save | null): void {
  useEffect((): (() => void) | undefined => {
    if (save === null) return undefined;
    unsaved.add(save);
    return (): void => {
      unsaved.delete(save);
    };
  }, [save]);
}

/** Saves the open forms, one after the other. Throws when one of them fails. */
export async function saveUnsaved(): Promise<void> {
  for (const save of [...unsaved]) await save();
}
