"use client";

import { APP_NAME } from "@api/contract";
import {
  Container,
  Group,
  Loader,
  Stack,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { PartLoader } from "@/components/part-loader";
import {
  getAddressAfterLogin,
  getLoginAddress,
  rememberTab,
} from "@/lib/address";
import { findTab, LOGIN_PATH, type RoomTab } from "@/lib/room-paths";
import {
  loadConnection,
  startAutoLogin,
  stopAutoLogin,
  type SavedConnection,
} from "@/lib/saved-connection";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  validate,
  type ConnectError,
  type ConnectionDetails,
} from "@/lib/server-address";
import { PAGE_WIDTH } from "@/lib/page-width";
import { closeSession, openSession, useSession } from "@/lib/session-store";

const loadRoomView = (): Promise<typeof import("@/components/room-view")> =>
  import("@/components/room-view");

const RoomView = dynamic(
  () => loadRoomView().then(({ RoomView }) => RoomView),
  {
    loading: PartLoader,
  },
);

export type Connection = {
  form: UseFormReturnType<ConnectionDetails>;
  connect: (details: ConnectionDetails) => void;
};

const ConnectionContext = createContext<Connection | null>(null);

/** For the login page. */
export function useConnection(): Connection {
  const connection: Connection | null = useContext(ConnectionContext);
  if (!connection) throw new Error("This needs a ConnectionProvider.");
  return connection;
}

/** Opens the login page or the room, depending on the connection. */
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
  const { session, isConnecting } = useSession();

  const router = useRouter();
  const path: string = usePathname();
  const isLogin: boolean = path === LOGIN_PATH;
  const tab: RoomTab | undefined = findTab(path);

  const restore = useEffectEvent((): void => {
    const saved: SavedConnection | null = loadConnection();
    if (!saved) return;
    form.setValues(saved.details);
    if (startAutoLogin() && saved.autoLogin) void connect(saved.details, true);
  });
  // The server can't read the browser's storage, so this waits for the browser.
  useEffect((): void => restore(), []);

  useEffect((): void => {
    // As it is now, since the effect above may have just started to connect.
    const now = useSession.getState();
    if (now.session) {
      if (isLogin) router.replace(getAddressAfterLogin());
      else if (tab) rememberTab(tab);
    } else if (!now.isConnecting && tab) {
      router.replace(getLoginAddress(tab));
    }
  }, [session, isConnecting, isLogin, tab, router]);

  async function connect(
    details: ConnectionDetails,
    isAutomatic: boolean = false,
  ): Promise<void> {
    // Needed right after connecting, so it loads in the meantime.
    loadRoomView().catch((): void => undefined);
    const failure: ConnectError | null = await openSession(details);
    if (failure === null) return;
    if (isAutomatic) form.setValues(stopAutoLogin(details));
    if (failure.field) form.setFieldError(failure.field, failure.message);
  }

  function handleDisconnect(): void {
    form.setValues(stopAutoLogin(form.getValues()));
    closeSession();
  }

  const isRoomShown: boolean = session !== null && !isLogin;
  return (
    <ConnectionContext
      value={{
        form,
        connect: (details: ConnectionDetails): void => void connect(details),
      }}
    >
      <Container
        size={isRoomShown ? PAGE_WIDTH : 480}
        w="100%"
        py="md"
        {...(isLogin && { my: "auto" })}
      >
        <Stack gap="lg">
          <VisuallyHidden component="h1">{APP_NAME}</VisuallyHidden>
          {session && !isLogin && (
            <RoomView session={session} onDisconnect={handleDisconnect} />
          )}
          {!session && !isLogin && (
            <Group gap="sm" role="status">
              <Loader size="sm" />
              <Text c="dimmed">
                {isConnecting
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
