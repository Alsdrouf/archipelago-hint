import {
  APP_NAME,
  type CurrentRoomResponse,
  type RoomDetails,
  type RoomState,
} from "@api/contract";

import { APP_DESCRIPTION } from "@/lib/app-info";

/**
 * What Discord and others show under a link to this website. They get a page of their own,
 * as the picture needs the full address, which only the request tells, and the real pages
 * are made in advance.
 */

/** Discord gives up after some seconds, and then shows nothing at all. */
const ROOM_MS = 2000;
const IMAGE = { path: "/link-preview.png", width: 1200, height: 630 } as const;
/** The line next to it in Discord. The blue that the website uses by default. */
const COLOR = "#228be6";

type LinkPreview = { title: string; description: string };

const WEBSITE: LinkPreview = {
  title: APP_NAME,
  description: APP_DESCRIPTION,
};

const GAMES: LinkPreview = {
  title: `Games · ${APP_NAME}`,
  description: "The games that can be played here.",
};

/** When the API doesn't answer. */
const ROOM: LinkPreview = {
  title: `Room · ${APP_NAME}`,
  description: "Join the current Archipelago game.",
};

const NO_ROOM: LinkPreview = {
  title: ROOM.title,
  description: "There is no game right now.",
};

const LOCKED_ROOM: LinkPreview = {
  title: ROOM.title,
  description: "This room needs a password.",
};

const STATES: Readonly<Record<RoomState, string>> = {
  lobby: "The lobby is open: add your game.",
  generating: "The game is being made.",
  running: "The game is running.",
  sleeping: "The game is asleep, and wakes up when someone connects.",
  stopped: "The game is stopped.",
  crashed: "The game is stopped.",
};

const count = (amount: number, name: string): string =>
  `${String(amount)} ${name}${amount === 1 ? "" : "s"}`;

function describeRoom({
  name,
  state,
  lobby,
  players,
}: RoomDetails): LinkPreview {
  const slots: readonly { game: string }[] = lobby?.entries ?? players;
  const games: number = new Set(slots.map(({ game }): string => game)).size;
  const size: string =
    slots.length === 0
      ? ""
      : `\n${count(slots.length, "player")}, ${count(games, "game")}`;
  return { title: name, description: STATES[state] + size };
}

/** As a visitor without the password sees it, so this never tells more than the page. */
async function previewRoom(apiUrl: string): Promise<LinkPreview> {
  try {
    const response: Response = await fetch(
      new URL("/api/rooms/current", apiUrl),
      { cache: "no-store", signal: AbortSignal.timeout(ROOM_MS) },
    );
    if (!response.ok) return ROOM;
    const { room, isLocked } = (await response.json()) as CurrentRoomResponse;
    if (isLocked) return LOCKED_ROOM;
    return room ? describeRoom(room) : NO_ROOM;
  } catch {
    return ROOM;
  }
}

async function previewPath(
  path: string,
  apiUrl: string | undefined,
): Promise<LinkPreview> {
  // Without an API, the website hosts nothing.
  if (!apiUrl) return WEBSITE;
  if (path === "/room") return previewRoom(apiUrl);
  return path === "/games" ? GAMES : WEBSITE;
}

const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (character: string): string => `&#${String(character.charCodeAt(0))};`,
  );

/** The page for a program that asks for `path`, on the website at `origin`. */
export async function renderLinkPreview(
  path: string,
  origin: string,
  apiUrl: string | undefined,
): Promise<string> {
  const { title, description }: LinkPreview = await previewPath(path, apiUrl);
  const tags: readonly (readonly [name: string, content: string])[] = [
    ["og:type", "website"],
    ["og:site_name", APP_NAME],
    ["og:title", title],
    ["og:description", description],
    ["og:url", origin + path],
    ["og:image", origin + IMAGE.path],
    ["og:image:width", String(IMAGE.width)],
    ["og:image:height", String(IMAGE.height)],
    ["og:image:alt", `The logo of ${APP_NAME}`],
  ];
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    ...tags.map(
      ([name, content]): string =>
        `<meta property="${name}" content="${escapeHtml(content)}">`,
    ),
    // Discord only shows the picture in full with this.
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="theme-color" content="${COLOR}">`,
    "</head><body></body></html>",
  ].join("\n");
}
