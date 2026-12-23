import type { ConnectionDetails } from "@/lib/server-address";

const KEY: string = "archipelago-hint:connection";

/** Stored instead of details when the user doesn't want them remembered. */
const OFF: string = "off";

export type SavedConnection = {
  details: ConnectionDetails;
  /** Off after disconnecting or a failed automatic login, until the next login. */
  autoLogin: boolean;
};

const listeners: Set<() => void> = new Set<() => void>();
/** Read from storage once, then kept here in case storage is turned off. */
let remembering: boolean | undefined;
/** Only opening the page logs in, not coming back to the form afterwards. */
let autoLoginTried: boolean = false;
/** The room that another page of this website asked to open. */
let openedRoom: ConnectionDetails | null = null;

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

/** Makes the connection page connect to this room when it opens next. */
export function openRoom(details: ConnectionDetails): void {
  openedRoom = details;
  autoLoginTried = false;
}

/** The last room, kept in this browser only. The password isn't encrypted. */
export function loadConnection(): SavedConnection | null {
  if (openedRoom) return { details: openedRoom, autoLogin: true };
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

/** After connecting. Only saves it if the user wants that. */
export function rememberConnection(details: ConnectionDetails): void {
  openedRoom = null;
  if (isRemembering()) saveConnection({ details, autoLogin: true });
}

/**
 * After disconnecting, or when connecting by itself failed, so that it doesn't try
 * again. Forgets the password. Returns what is left to fill in the form with.
 */
export function stopAutoLogin(details: ConnectionDetails): ConnectionDetails {
  openedRoom = null;
  const withoutPassword: ConnectionDetails = { ...details, password: "" };
  if (isRemembering()) {
    saveConnection({ details: withoutPassword, autoLogin: false });
  }
  return withoutPassword;
}

function saveConnection({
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
