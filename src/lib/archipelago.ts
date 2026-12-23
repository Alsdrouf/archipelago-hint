import type { RoomAddress } from "@api/contract";
import {
  Client,
  LoginError,
  type ConnectionOptions,
  type DataPackage,
} from "archipelago.js";

import { savedNames, saveNames } from "@/lib/saved-names";
import {
  buildAddress,
  ConnectError,
  type ConnectionDetails,
} from "@/lib/server-address";
import { findRoomAddress } from "@/lib/site-store";
import { createServerFeed, type ServerFeed } from "@/lib/server-feed";

/** The Archipelago version reported to servers; archipelago.js 2.1.0 defaults to 0.6.3. */
const CLIENT_VERSION: Required<ConnectionOptions>["version"] = {
  major: 0,
  minor: 6,
  build: 8,
};

/** How long a server may stay silent while connecting. */
const SILENCE_TIMEOUT_MS: number = 20_000;

/** Item and location names already downloaded, so a retry doesn't fetch them again. */
let knownNames: DataPackage = { games: {} };

export type Session = {
  client: Client;
  feed: ServerFeed;
  /** What the user connected to, which can be another address underneath. */
  server: string;
};

function describeError(
  error: unknown,
  details: ConnectionDetails,
): ConnectError {
  if (error instanceof ConnectError) return error;

  if (error instanceof LoginError) {
    if (error.errors.includes("InvalidSlot")) {
      return new ConnectError(
        "This room has no slot with that name. Upper and lower case matter.",
        "slot",
      );
    }
    if (error.errors.includes("InvalidPassword")) {
      return new ConnectError(
        details.password
          ? "Wrong password."
          : "This room or player needs a password.",
        "password",
      );
    }
    if (error.errors.includes("IncompatibleVersion")) {
      return new ConnectError(
        "This server needs a different Archipelago version than the app supports.",
      );
    }
    return new ConnectError(
      `The server refused the connection (${error.errors.join(", ") || "no reason given"}).`,
    );
  }

  return new ConnectError(
    `Couldn't reach ${details.host.trim()}:${details.port.trim()}. Check the address and port, and open the room page to make sure the room is awake.`,
  );
}

/**
 * URLs drop a scheme's standard port, so `wss://host:443` has an empty `port`,
 * which archipelago.js mistakes for "no port given" and replaces with 38281.
 * Pinning `port` keeps the one the user typed; `href` is still correct.
 */
function createServerUrl(address: string, port: string): URL {
  const url: URL = new URL(address);
  Object.defineProperty(url, "port", {
    value: String(Number(port)),
    writable: true,
  });
  return url;
}

/**
 * This website passes connections on to its own room. That also works when the
 * page is encrypted, while browsers then refuse unencrypted servers.
 */
async function findOwnRoom({
  host,
  port,
}: ConnectionDetails): Promise<URL | null> {
  const room: RoomAddress | null = await findRoomAddress();
  if (
    room === null ||
    host.trim().toLowerCase() !== room.domain.toLowerCase() ||
    Number(port) !== room.port
  ) {
    return null;
  }
  const { protocol, host: site, port: sitePort }: Location = window.location;
  const isEncrypted: boolean = protocol === "https:";
  return createServerUrl(
    `${isEncrypted ? "wss" : "ws"}://${site}/api/socket`,
    sitePort || (isEncrypted ? "443" : "80"),
  );
}

/** Without a scheme, tries wss:// and then ws://, like other Archipelago clients. */
async function login(
  client: Client,
  address: string,
  details: ConnectionDetails,
  signal: AbortSignal,
): Promise<void> {
  const ownRoom: URL | null = await findOwnRoom(details);
  const addresses: URL[] = (
    /^wss?:\/\//i.test(address)
      ? [address]
      : [`wss://${address}`, `ws://${address}`]
  ).map((candidate: string): URL => createServerUrl(candidate, details.port));
  if (ownRoom) addresses.unshift(ownRoom);

  let lastError: unknown;
  for (const candidate of addresses) {
    try {
      // Joining without a game makes this a text-only client, so it never affects play.
      await client.login(candidate, details.slot.trim(), "", {
        password: details.password,
        slotData: false,
        version: CLIENT_VERSION,
      });
      return;
    } catch (error: unknown) {
      lastError = error;
      // Once a server has answered, another scheme won't help.
      if (client.socket.connected || signal.aborted) break;
    }
  }
  throw lastError;
}

/** Logs in to a room. Always throws a {@link ConnectError} on failure. */
export async function connect(details: ConnectionDetails): Promise<Session> {
  const address: string | null = buildAddress(details.host, details.port);
  if (!address) throw new ConnectError("Enter a valid server address.", "host");

  // Logging in also downloads the item and location names that aren't known or saved.
  const client: Client = new Client();
  client.package.importPackage(knownNames);
  client.package.setCache(savedNames);
  const feed: ServerFeed = createServerFeed(client);

  const abort: AbortController = new AbortController();
  const attempt: Promise<void> = login(client, address, details, abort.signal);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWatching: () => void = (): void => undefined;
  const timeout: Promise<never> = new Promise<never>((_, reject): void => {
    const restart = (): void => {
      clearTimeout(timer);
      timer = setTimeout(
        (): void =>
          reject(new ConnectError("The server took too long to answer.")),
        SILENCE_TIMEOUT_MS,
      );
    };
    restart();
    // Rooms with many games send a lot of names, so only silence counts.
    client.socket.on("receivedPacket", restart);
    stopWatching = (): void => {
      clearTimeout(timer);
      client.socket.off("receivedPacket", restart);
    };
  });

  try {
    await Promise.race([attempt, timeout]);
    return { client, feed, server: address.replace(/^wss?:\/\//i, "") };
  } catch (error) {
    // A refused login leaves the socket open, and a slow one may still finish.
    abort.abort();
    client.socket.disconnect();
    attempt.then(
      (): void => client.socket.disconnect(),
      (): void => client.socket.disconnect(),
    );
    throw describeError(error, details);
  } finally {
    stopWatching();
    knownNames = client.package.exportPackage();
    saveNames(knownNames);
  }
}
