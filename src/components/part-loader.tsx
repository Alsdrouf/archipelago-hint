import { Center, Loader } from "@mantine/core";
import type { ReactElement } from "react";

/** In place of a part of the page whose code is still loading. */
export function PartLoader(): ReactElement {
  return (
    <Center py="xl">
      <Loader size="sm" aria-label="Loading" />
    </Center>
  );
}

/**
 * For a pop-up whose code is still loading. Without this, React would hide what is
 * around the pop-up until then.
 */
export function NoLoader(): null {
  return null;
}
