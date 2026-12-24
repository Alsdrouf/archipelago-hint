import { useSyncExternalStore } from "react";

/** Not in TypeScript's types, as only Chrome, Edge and the like have it. */
type InstallPrompt = Event & {
  prompt: () => Promise<{ outcome: "accepted" | "dismissed" }>;
};

let offer: InstallPrompt | null = null;
const listeners: Set<() => void> = new Set<() => void>();

function setOffer(next: InstallPrompt | null): void {
  offer = next;
  listeners.forEach((listener: () => void): void => listener());
}

// Right away, as the browser only says it once, when the page has loaded.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event: Event): void => {
    // The menu offers it, instead of a banner over the page.
    event.preventDefault();
    setOffer(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", (): void => setOffer(null));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => void listeners.delete(listener);
}

/** Asks the browser to install the website. Each offer works once. */
async function install(): Promise<void> {
  const current: InstallPrompt | null = offer;
  setOffer(null);
  await current?.prompt();
}

/** Null when it is installed already, or when this browser can't do it from a page. */
export function useInstall(): (() => Promise<void>) | null {
  const current: InstallPrompt | null = useSyncExternalStore(
    subscribe,
    (): InstallPrompt | null => offer,
    (): null => null,
  );
  return current === null ? null : install;
}
