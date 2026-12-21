import { useEffect, useState } from "react";

/** Browsers limit how often the address may change, so typing is grouped. */
const WRITE_DELAY_MS: number = 300;

/** What each setting should be in the address. Null leaves it out. */
const settings: Map<string, string | null> = new Map<string, string | null>();
let timer: ReturnType<typeof setTimeout> | undefined;

function getAddress(path: string): string {
  const parameters: URLSearchParams = new URLSearchParams(
    window.location.search,
  );
  for (const [name, value] of settings) {
    if (value === null) parameters.delete(name);
    else parameters.set(name, value);
  }
  const search: string = parameters.toString();
  return search ? `${path}?${search}` : path;
}

function writeSettings(): void {
  clearTimeout(timer);
  const { pathname, search }: Location = window.location;
  const address: string = getAddress(pathname);
  if (address !== pathname + search) {
    window.history.replaceState(null, "", address);
  }
}

/** Opens another path with the same settings, without loading a page. */
export function openPath(path: string): void {
  clearTimeout(timer);
  window.history.pushState(null, "", getAddress(path));
}

/**
 * Going back brings back an address with the settings of that time. The page
 * keeps the current ones, so put those in the address again.
 */
export function keepSettingsOnBack(): () => void {
  const write = (): void => {
    clearTimeout(timer);
    timer = setTimeout(writeSettings);
  };
  window.addEventListener("popstate", write);
  window.addEventListener("pagehide", writeSettings);
  return (): void => {
    window.removeEventListener("popstate", write);
    window.removeEventListener("pagehide", writeSettings);
  };
}

/**
 * State that is kept in the address, so that it survives a refresh. It is left
 * out of the address while it has its usual value.
 */
export function useAddressState<T extends string>(
  name: string,
  usual: T,
  /** The values it can have, when it is not free text. */
  allowed?: readonly T[],
): [value: T, setValue: (value: T) => void] {
  const [value, setValue] = useState<T>((): T => {
    if (typeof window === "undefined") return usual;
    const saved: string | null = new URLSearchParams(
      window.location.search,
    ).get(name);
    if (saved === null) return usual;
    if (!allowed) return saved as T;
    return allowed.find((option: T): boolean => option === saved) ?? usual;
  });
  useEffect((): void => {
    settings.set(name, value === usual ? null : value);
    clearTimeout(timer);
    timer = setTimeout(writeSettings, WRITE_DELAY_MS);
  }, [name, usual, value]);
  return [value, setValue];
}

const SWITCH_VALUES: readonly ("on" | "off")[] = ["on", "off"];

/** The same for something that is usually off. */
export function useAddressSwitch(
  name: string,
): [isOn: boolean, setIsOn: (isOn: boolean) => void] {
  const [value, setValue] = useAddressState<"on" | "off">(
    name,
    "off",
    SWITCH_VALUES,
  );
  return [
    value === "on",
    (isOn: boolean): void => setValue(isOn ? "on" : "off"),
  ];
}
