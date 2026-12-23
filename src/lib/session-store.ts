import { create, type StoreApi, type UseBoundStore } from "zustand";

import type { Session } from "@/lib/archipelago";
import { rememberConnection } from "@/lib/saved-connection";
import { ConnectError, type ConnectionDetails } from "@/lib/server-address";

type SessionState = {
  session: Session | null;
  isConnecting: boolean;
  error: { title: string; message: string } | null;
};

/**
 * The connection to a room. It isn't part of a page, so that it goes on while the
 * pages next to the hints are open.
 */
export const useSession: UseBoundStore<StoreApi<SessionState>> =
  create<SessionState>()((): SessionState => ({
    session: null,
    isConnecting: false,
    error: null,
  }));

/** Counts up, so that an attempt can tell if it's still the current one. */
let lastAttempt: number = 0;

export const clearSessionError = (): void =>
  useSession.setState({ error: null });

/** Also stops connecting. */
export function closeSession(): void {
  lastAttempt += 1;
  const { session } = useSession.getState();
  // First, as a connection that ends while it is here counts as lost.
  useSession.setState({ session: null, isConnecting: false, error: null });
  session?.client.socket.disconnect();
}

function keepSession(session: Session): void {
  session.client.socket.on("disconnected", (): void => {
    if (useSession.getState().session !== session) return;
    useSession.setState({
      session: null,
      error: {
        title: "Connection lost",
        message: "The server closed the connection. Connect again to continue.",
      },
    });
  });
  useSession.setState({ session, isConnecting: false });
}

function describeFailure(failure: unknown): ConnectError {
  return failure instanceof ConnectError
    ? failure
    : new ConnectError("Something went wrong while connecting.");
}

/** Returns why it failed. Null when it worked, or when it no longer matters. */
export async function openSession(
  details: ConnectionDetails,
): Promise<ConnectError | null> {
  const { session, isConnecting } = useSession.getState();
  if (isConnecting || session) return null;

  lastAttempt += 1;
  const attempt: number = lastAttempt;
  const isCurrent = (): boolean => attempt === lastAttempt;
  useSession.setState({ isConnecting: true, error: null });
  try {
    const { connect } = await import("@/lib/archipelago");
    const next: Session = await connect(details);
    if (!isCurrent()) {
      next.client.socket.disconnect();
      return null;
    }
    keepSession(next);
    rememberConnection(details);
    return null;
  } catch (failure: unknown) {
    if (!isCurrent()) return null;
    const reason: ConnectError = describeFailure(failure);
    useSession.setState({
      isConnecting: false,
      // The form shows the others at their field.
      error: reason.field
        ? null
        : { title: "Connection failed", message: reason.message },
    });
    return reason;
  }
}
