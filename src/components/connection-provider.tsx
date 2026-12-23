"use client";

import { Container, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import type { Client } from "archipelago.js";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { PartLoader } from "@/components/part-loader";
import { getAddressAfterLogin, getLoginAddress } from "@/lib/address";
import type { Session } from "@/lib/archipelago";
import { findTab, LOGIN_PATH, type RoomTab } from "@/lib/room-paths";
import {
  loadConnection,
  rememberConnection,
  startAutoLogin,
  stopAutoLogin,
  type SavedConnection,
} from "@/lib/saved-connection";
import {
  ConnectError,
  DEFAULT_HOST,
  DEFAULT_PORT,
  validate,
  type ConnectionDetails,
} from "@/lib/server-address";

const RoomView = dynamic(
  () => import("@/components/room-view").then(({ RoomView }) => RoomView),
  { loading: PartLoader },
);

/** "starting" until the browser's storage was read. */
type Phase = "starting" | "idle" | "connecting";

export type Connection = {
  form: UseFormReturnType<ConnectionDetails>;
  isConnecting: boolean;
  error: { title: string; message: string } | null;
  connect: (details: ConnectionDetails) => void;
  clearError: () => void;
};

const ConnectionContext = createContext<Connection | null>(null);

/** For the login page. */
export function useConnection(): Connection {
  const connection: Connection | null = useContext(ConnectionContext);
  if (!connection) throw new Error("This needs a ConnectionProvider.");
  return connection;
}

/** Keeps the connection, and opens the login page or the room depending on it. */
export function ConnectionProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  // Kept here rather than in the form, so the values survive a disconnect.
  const form: UseFormReturnType<ConnectionDetails> = useForm<ConnectionDetails>(
    {
      initialValues: {
        host: DEFAULT_HOST,
        port: DEFAULT_PORT,
        slot: "",
        password: "",
      },
      validate,
    },
  );
  const [phase, setPhase] = useState<Phase>("starting");
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<Connection["error"]>(null);
  const clientRef = useRef<Client | null>(null);
  /** Counts up, so that an attempt can tell if it's still the current one. */
  const attemptRef = useRef<number>(0);
  const mounted = useRef<boolean>(false);

  const router = useRouter();
  const path: string = usePathname();
  const isLogin: boolean = path === LOGIN_PATH;
  const tab: RoomTab | undefined = findTab(path);

  useEffect((): (() => void) => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      // Hot reloads re-run effects straight away, so only disconnect if these
      // pages are still gone a moment later.
      setTimeout((): void => {
        if (mounted.current) return;
        attemptRef.current += 1;
        const current: Client | null = clientRef.current;
        clientRef.current = null;
        current?.socket.disconnect();
        // Next.js keeps pages that were left, and may show this one again.
        setSession(null);
        setPhase("starting");
      });
    };
  }, []);

  const restore = useEffectEvent((): void => {
    const saved: SavedConnection | null = loadConnection();
    if (saved) {
      form.setValues(saved.details);
      if (startAutoLogin() && saved.autoLogin) {
        void connect(saved.details, true);
      }
    }
    // Once this effect is done, as it would otherwise render twice in a row.
    queueMicrotask((): void =>
      setPhase((current: Phase): Phase =>
        current === "starting" ? "idle" : current,
      ),
    );
  });
  // The server can't read the browser's storage, so this waits for the browser.
  useEffect((): void => restore(), []);

  useEffect((): void => {
    if (session && isLogin) router.replace(getAddressAfterLogin());
    else if (!session && phase === "idle" && tab) {
      router.replace(getLoginAddress(tab));
    }
  }, [session, phase, isLogin, tab, router]);

  async function connect(
    details: ConnectionDetails,
    isAutomatic: boolean = false,
  ): Promise<void> {
    if (phase === "connecting" || session) return;

    attemptRef.current += 1;
    const attempt: number = attemptRef.current;
    const isCurrent = (): boolean => attempt === attemptRef.current;
    setError(null);
    setPhase("connecting");
    try {
      // Needed right after connecting, so it loads in the meantime.
      import("@/components/room-view").catch((): void => undefined);
      const archipelago = await import("@/lib/archipelago");
      const next: Session = await archipelago.connect(details);
      if (!isCurrent()) {
        next.client.socket.disconnect();
        return;
      }
      open(next);
      rememberConnection(details);
    } catch (failure: unknown) {
      if (!isCurrent()) return;
      if (isAutomatic) form.setValues(stopAutoLogin(details));
      if (failure instanceof ConnectError && failure.field) {
        form.setFieldError(failure.field, failure.message);
      } else {
        setError({
          title: "Connection failed",
          message:
            failure instanceof ConnectError
              ? failure.message
              : "Something went wrong while connecting.",
        });
      }
    }
    setPhase("idle");
  }

  function open(next: Session): void {
    const connected: Client = next.client;
    clientRef.current = connected;
    connected.socket.on("disconnected", (): void => {
      // handleDisconnect clears the ref first, so this only sees dropped connections.
      if (clientRef.current !== connected) return;
      clientRef.current = null;
      setSession(null);
      setError({
        title: "Connection lost",
        message: "The server closed the connection. Connect again to continue.",
      });
    });
    setSession(next);
  }

  function handleDisconnect(): void {
    clientRef.current = null;
    session?.client.socket.disconnect();
    form.setValues(stopAutoLogin(form.getValues()));
    setSession(null);
  }

  const isRoomShown: boolean = session !== null && !isLogin;
  return (
    <ConnectionContext
      value={{
        form,
        // Still true while the room opens.
        isConnecting: phase === "connecting" || session !== null,
        error,
        connect: (details: ConnectionDetails): void => void connect(details),
        clearError: (): void => setError(null),
      }}
    >
      <Container size={isRoomShown ? 1280 : 480} py={{ base: 64, sm: 80 }}>
        <Stack gap="lg">
          <Title order={1} size="h2">
            Archipelago Hint
          </Title>
          {session && !isLogin && (
            <RoomView session={session} onDisconnect={handleDisconnect} />
          )}
          {!session && !isLogin && (
            <Group gap="sm" role="status">
              <Loader size="sm" />
              <Text c="dimmed">
                {phase === "connecting"
                  ? `Connecting to ${form.getValues().host}…`
                  : "Loading…"}
              </Text>
            </Group>
          )}
          {children}
        </Stack>
      </Container>
    </ConnectionContext>
  );
}
