import type { ConnectionDetails } from "@/lib/archipelago";

const KEY: string = "archipelago-hint:connection";

/** Stored instead of details when the user doesn't want them remembered. */
const OFF: string = "off";

export type SavedConnection = {
  details: ConnectionDetails;
  /** Off after an automatic login failed, until the next successful login. */
  autoLogin: boolean;
};

const listeners: Set<() => void> = new Set<() => void>();
/** Read from storage once, then kept here in case storage is turned off. */
let remembering: boolean | undefined;
/** Only opening the page logs in, not coming back to the form afterwards. */
let autoLoginTried: boolean = false;

function isDetails(value: unknown): value is ConnectionDetails {
  return (
    typeof value === "object" &&
    value !== null &&
    "host" in value &&
    "port" in value &&
    "slot" in value &&
    "password" in value &&
    typeof value.host === "string" &&
    typeof value.port === "string" &&
    typeof value.slot === "string" &&
    typeof value.password === "string"
  );
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function write(text: string | null): void {
  try {
    if (text === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, text);
  } catch {
    // Without storage, the details have to be typed again next time.
  }
}

/** The last room, kept in this browser only. The password isn't encrypted. */
export function loadConnection(): SavedConnection | null {
  try {
    const saved: unknown = JSON.parse(read() ?? "null");
    if (!isDetails(saved)) return null;
    const { host, port, slot, password }: ConnectionDetails = saved;
    return {
      details: { host, port, slot, password },
      autoLogin: !("autoLogin" in saved) || saved.autoLogin === true,
    };
  } catch {
    return null;
  }
}

export function saveConnection({
  details: { host, port, slot, password },
  autoLogin,
}: SavedConnection): void {
  write(JSON.stringify({ host, port, slot, password, autoLogin }));
}

/** True the first time it is called after the page opened. */
export function startAutoLogin(): boolean {
  if (autoLoginTried) return false;
  autoLoginTried = true;
  return true;
}

export function isRemembering(): boolean {
  remembering ??= read() !== OFF;
  return remembering;
}

/** Turning it off erases the saved details straight away. */
export function setRemembering(value: boolean): void {
  remembering = value;
  write(value ? null : OFF);
  for (const listener of listeners) listener();
}

export function subscribeToRemembering(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => {
    listeners.delete(listener);
  };
}
