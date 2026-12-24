/**
 * What the API and the website send each other. The website imports these types
 * straight from here, so this file must not import anything.
 */

export const APP_NAME = "Archipelago Web UI";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const PASSKEY_NAME_MAX = 60;

/** Where the room is, for game clients. */
export type RoomAddress = { domain: string; port: number };

/** GET /api/account */
export type AccountResponse = {
  /** Whether this browser is signed in. There is only one account. */
  isAdmin: boolean;
  room: RoomAddress;
  /** Whether the admin can sign in with a passkey here. */
  hasPasskeys: boolean;
  /** Game files that wait for the admin. Only the admin sees how many. */
  waitingGames: number;
};

export type Passkey = {
  id: string;
  name: string;
  /** ISO 8601. */
  createdAt: string | null;
};

/** GET /api/account/sign-in-methods */
export type SignInMethods = {
  /** Whether it asks for a code after the password. */
  hasTwoFactor: boolean;
  passkeys: Passkey[];
};

/** POST /api/auth/sign-in/username */
export type SignInResponse = {
  /** Then a code has to be entered first. */
  twoFactorRedirect?: boolean;
};

/** POST /api/auth/two-factor/enable */
export type TwoFactorSetup = { totpURI: string; backupCodes: string[] };

/** POST /api/auth/two-factor/generate-backup-codes */
export type BackupCodesResponse = { backupCodes: string[] };

/** What the log has, by what it is about. */
export const AUDIT_KINDS = {
  rooms: [
    "room.create",
    "room.import",
    "room.change",
    "room.generate",
    "room.generate-failed",
    "room.cancel",
    "room.reopen",
    "room.start",
    "room.stop",
    "room.restart",
    "room.command",
    "room.discord",
    "room.back-up",
    "room.restore",
    "room.open",
    "room.delete",
    "room.crash",
  ],
  players: [
    "player.add",
    "player.change",
    "player.remove",
    "player.lock",
    "player.unlock",
  ],
  /** What players type with "!". Only in the log of their room. */
  commands: ["player.command"],
  games: [
    "apworld.add",
    "apworld.approve",
    "apworld.refuse",
    "apworld.remove",
    "rom.add",
    "rom.remove",
  ],
  security: [
    "sign-in",
    "sign-in.password",
    "sign-in.failed",
    "sign-in.blocked",
    "password.change",
    "password.reset",
    "two-factor.on",
    "two-factor.off",
    "two-factor.codes",
    "passkey.add",
    "passkey.remove",
    "requests.blocked",
  ],
  website: ["website.start", "website.error"],
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export type AuditAction = (typeof AUDIT_KINDS)[AuditKind][number];

/** What the admin may have to do something about. */
export const AUDIT_PROBLEMS: readonly AuditAction[] = [
  "room.generate-failed",
  "room.crash",
  "sign-in.failed",
  "sign-in.blocked",
  "requests.blocked",
  "website.error",
];

/** What to look for in the logs. An empty "all" matches everything. */
export type AuditQuery =
  | { all: AuditQuery[] }
  | { some: AuditQuery[] }
  | { not: AuditQuery }
  | { actions: AuditAction[] }
  /** An AuditActor, "any", or a part of a player's name. */
  | { who: string }
  /** A part of the name that it is about, of the detail, or of any of it. */
  | { name: string }
  | { detail: string }
  | { text: string };
export const AUDIT_QUERY_MAX = 8000;

/** A visitor is someone who isn't known, such as before signing in. */
export const AUDIT_ACTORS = ["admin", "player", "visitor", "website"] as const;
export type AuditActor = (typeof AUDIT_ACTORS)[number];

export type AuditEntry = {
  id: number;
  /** ISO 8601. The last time, when it happened more than once. */
  createdAt: string;
  /** How often it happened in a row. */
  count: number;
  actor: AuditActor;
  action: AuditAction;
  /** The name of what it was done to, or the address that it came from. */
  target: string;
  /**
   * Whether the room, settings or game file is still there. Null when it is about
   * something else, or when it isn't known, as for older entries.
   */
  subject: "there" | "deleted" | null;
  detail: string | null;
};

/** GET /api/audit/:id/subject. What an entry is about, as it is now. */
export type AuditSubject =
  | { type: "room"; room: RoomSummary }
  | {
      type: "settings";
      name: string;
      game: string;
      yaml: string;
      roomName: string;
    }
  | { type: "apworld"; apworld: Apworld };

/**
 * GET /api/audit?query=&page= for everything, with an AuditQuery as JSON, and GET /api/audit/rooms/:id with
 * the same options for one room. That one is deleted together with the room.
 */
export type AuditResponse = {
  entries: AuditEntry[];
  /** How many match, over all pages. */
  total: number;
  pageSize: number;
};

export const RELEASE_MODES = [
  "auto",
  "enabled",
  "disabled",
  "goal",
  "auto-enabled",
] as const;
export type ReleaseMode = (typeof RELEASE_MODES)[number];
export const REMAINING_MODES = ["enabled", "disabled", "goal"] as const;
export type RemainingMode = (typeof REMAINING_MODES)[number];

export const ROOM_NAME_MAX = 60;
export const ROOM_PASSWORD_MAX = 60;
export const COMMAND_MAX = 500;
export const GAME_BYTES_MAX: number = 64 * 1024 * 1024;

export type RoomSettings = {
  /** Empty when the room has none. */
  password: string;
  /** In percent of the checks of a game. */
  hintCost: number;
  releaseMode: ReleaseMode;
  collectMode: ReleaseMode;
  remainingMode: RemainingMode;
  /** Playing time after which a player gets a free hint. 0 is never. */
  freeHintMinutes: number;
  /** Playing time without a check after which they get a hint. 0 is never. */
  stuckHintMinutes: number;
  /** Whether players can protect their slot with a password of their own. */
  slotPasswords: boolean;
};
export const HINT_MINUTES_MAX: number = 24 * 60;

export type RoomState =
  /** Players add their settings, and there is no game yet. */
  | "lobby"
  | "generating"
  | "running"
  /** Starts when someone connects. */
  | "sleeping"
  /** The admin stopped it, so it only starts when they do. */
  | "stopped"
  /** It ended by itself. Its log says why. */
  | "crashed";

export type RoomFile = { name: string; size: number };

/**
 * What a player has to do to win, in the words of their game. The rooms' own server
 * also tells it to anyone who is connected, as `GOALS_KEY` in its storage.
 */
export type PlayerGoal = {
  /** Null when no setting of the game chooses it. */
  goal: string | null;
  /** Other settings that can belong to it, such as how much it takes. */
  related: { name: string; value: string }[];
};

/**
 * What the rooms' own server tells everyone who is connected, on top of what
 * Archipelago does. Only the server can change it. See room/activity.py.
 */
const ROOM_KEY = "_read_archipelago_hint_";
/** Has a `PlayerGoal` for each slot. */
export const GOALS_KEY = `${ROOM_KEY}goals`;
/** Has the `{ id }` of the room on its website. */
export const ROOM_ID_KEY = `${ROOM_KEY}room`;
/** Has a `RoomActivity`, and tells when it changes. */
export const ACTIVITY_KEY = `${ROOM_KEY}progress`;
/** Has a `SlotChecks`. */
export const checksKey = (slot: number): string =>
  `${ROOM_KEY}checks_${String(slot)}`;
/** Has a list of `HistoryRow`, oldest first. */
export const historyKey = (page: number): string =>
  `${ROOM_KEY}history_${String(page)}`;
export const HISTORY_PAGE = 1000;

/** Times are in seconds since 1970. */
export type PlayerActivity = {
  checked: number;
  total: number;
  /** Not when others collected items. Null when there was none yet. */
  lastCheckAt: number | null;
  playedSeconds: number;
  /** Null before the goal, and 0 when it isn't known. */
  finishedAt: number | null;
};
export type RoomActivity = {
  historyCount: number;
  /** By slot. */
  players: Record<string, PlayerActivity>;
};
/** The ids of a player's locations. */
export type SlotChecks = { done: number[]; left: number[] };
export type HistoryRow = [
  /** 0 when it isn't known. */
  time: number,
  finder: number,
  receiver: number,
  item: number,
  location: number,
  flags: number,
  /** 1 when all of a player's items were given out at once. */
  isAutomatic: number,
];

/**
 * GET /api/rooms/:id/reachable. Only for games that were made on this website, as it
 * makes them again to know their rules.
 */
export type ReachableResponse = {
  /** The locations that are left and can be reached, by slot. Null when unknown. */
  reachable: Record<string, number[]> | null;
  /** Whether something newer is on its way. */
  isUpdating: boolean;
};

export type RoomPlayer = {
  slot: number;
  name: string;
  game: string;
  /** Null when the game doesn't tell. */
  goal: PlayerGoal | null;
  files: RoomFile[];
  /** Whether its settings came from the browser that asks. */
  isOwn: boolean;
  /**
   * To read its settings with GET /api/rooms/:id/entries/:entry. Null when they are
   * someone else's, or when the game wasn't made on this website.
   */
  settingsId: number | null;
  /** Whether only a password of their own opens this slot. */
  hasPassword: boolean;
};

export const SLOT_PASSWORD_MIN = 4;

/**
 * PUT /api/rooms/:id/players/:slot/password, or in the lobby
 * /api/rooms/:id/entries/:entry/password. For whose settings
 * it was made with, the admin, and those who know the current one.
 */
export type SlotPasswordChange = {
  /** Null removes it. */
  password: string | null;
  /** The one until now, from another browser than the player's. */
  current?: string;
};
export type SlotPasswordResponse = {
  /** When the room still runs with an older version, which can't check it yet. */
  needsRestart: boolean;
};

/**
 * GET /api/rooms/:id/progress. Only for the admin, also for rooms that were kept. It is
 * up to a minute old while the room runs.
 */
export type RoomProgressResponse = {
  /** By slot. */
  players: Record<string, PlayerActivity>;
};

/** GET /api/rooms. Only for the admin. */
export type RoomSummary = {
  id: string;
  name: string;
  state: RoomState;
  /** The one that people can play. The others are kept for later. */
  isCurrent: boolean;
  /** Those of a lobby are the ones who added a game so far. */
  players: Pick<RoomPlayer, "slot" | "name" | "game">[];
  /** ISO 8601. */
  createdAt: string;
  /**
   * When its server started for the first time. Null when it never did, and "unknown"
   * for games from before this was recorded.
   */
  startedAt: string | null;
  lastActiveAt: string;
};

export const GAMES_PER_PLAYER_MAX = 10;
/** The settings of one game, in characters. */
export const YAML_MAX = 200_000;

/** The settings that a player added for one game. */
/** Lets the admin look at the room as a player sees it, once and within a minute. */
export type WatchResponse = {
  /**
   * Takes the place of the password. Null when the room runs since before this was
   * possible, so that it has to restart first.
   */
  key: string | null;
};

export type LobbyEntry = {
  id: number;
  name: string;
  game: string;
  isReady: boolean;
  /** Whether it came from the browser that asks. */
  isOwn: boolean;
  /** Whether only a password of their own will open this slot. */
  hasPassword: boolean;
};

export type RoomLobby = {
  /** Not a limit for the admin. */
  gamesPerPlayer: number;
  entries: LobbyEntry[];
  /** Why the last try to generate failed. */
  problem: string | null;
  /** What Archipelago printed then. Only for the admin. */
  log: string | null;
};

/** What happens to the current room when another one takes its place. */
export const PREVIOUS_ROOM = ["keep", "delete"] as const;
export type PreviousRoom = (typeof PREVIOUS_ROOM)[number];

/** POST /api/rooms/lobby */
export type NewLobby = {
  name: string;
  gamesPerPlayer: number;
  slotPasswords: boolean;
  previous: PreviousRoom;
};

/** POST /api/rooms/:id/lobby */
export type RoomReopening = { previous: PreviousRoom };

/** GET /api/rooms/:id/entries/:entry */
export type EntryYaml = { yaml: string };
/** To add or replace one. */
export type EntryChange = EntryYaml & {
  /** For the slot. Null removes it, and without it, it stays as it is. */
  password?: string | null;
};

/** PUT /api/rooms/:id/entries/:entry/ready */
export type ReadyChange = { isReady: boolean };

/** POST /api/rooms/:id/generation */
export type NewGeneration = {
  /** The entries that the admin doesn't want to wait for. */
  notReady: number[];
};

/** GET /api/games */
export type GameChoice = {
  name: string;
  /** False when it needs something that this website doesn't have. */
  isAvailable: boolean;
  /** Because a ROM is missing, which the admin could add. */
  needsRom: boolean;
  /** Not one of Archipelago's own, but from an .apworld file. */
  isAdded: boolean;
};

type NumberName = { name: string; number: number };

/** How an option is filled in, with what it is when it is left out. */
export type OptionKind =
  | { type: "toggle"; default: boolean | "random" }
  | {
      type: "choice";
      choices: { value: string; label: string }[];
      /** Any other text is fine too. */
      allowsText: boolean;
      default: string;
    }
  | {
      type: "range";
      min: number;
      max: number;
      /** Numbers with a name. They can be outside of the range. */
      names: NumberName[];
      default: number | "random";
    }
  | { type: "text"; default: string }
  /** The keys are from the game's items or locations, or anything when null. */
  | { type: "set"; keys: OptionKeys; default: string[] }
  | {
      type: "counter";
      keys: OptionKeys;
      min: number | null;
      max: number | null;
      default: Record<string, number>;
    }
  /** Can only be changed in the YAML. */
  | { type: "other" };

export type OptionKeys = string[] | "items" | "locations" | null;

export type GameOption = {
  key: string;
  name: string;
  description: string;
} & OptionKind;

export type OptionGroup = {
  name: string;
  isCollapsed: boolean;
  options: GameOption[];
};

/** GET /api/games/form?name= */
export type GameForm = {
  groups: OptionGroup[];
  /** Sets of values that the game's author thought of. */
  presets: { name: string; values: Record<string, unknown> }[];
  items: string[];
  locations: string[];
};

export const NOTE_MAX = 500;

/** Nothing in a file runs, and nobody can download it, before it is approved. */
export type ApworldState = "pending" | "approved" | "refused";

/** GET /api/apworlds. Players only see their own and the approved ones. */
export type Apworld = {
  id: string;
  state: ApworldState;
  /** Why it was refused. */
  note: string | null;
  /** Whether this browser sent it. */
  isOwn: boolean;
  fileName: string;
  /** What it says itself. Null when it doesn't. */
  game: string | null;
  version: string | null;
  /** Python packages that it asks for. This website doesn't add any. */
  requirements: string[];
  size: number;
  createdAt: string;
  /** Why it can't be used. */
  problem: string | null;
};

/** POST /api/apworlds */
export type NewApworld = { id: string };

/** POST /api/apworlds/:id/decision */
export type ApworldDecision = {
  isApproved: boolean;
  note?: string;
};

/** What code can do, from the most to the least unusual in a game. */
export const FINDING_KINDS = [
  /** Starts other programs. */
  "programs",
  /** Runs code that is made up while it runs. */
  "code",
  /** Looks for passwords, or sends to places that are used to collect them. */
  "secrets",
  /** Has text that hides what it is. */
  "hidden",
  /** Uses Windows directly, or other programs that run. */
  "system",
  "network",
  /** Changes or deletes files. */
  "files",
  /** Programs or archives inside of the file. */
  "included",
  /** Code that couldn't be read. */
  "unread",
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

export type FindingPlace = {
  file: string;
  /** Null when it is about the whole file. */
  line: number | null;
  code: string;
  /** Whether it happens as soon as the game is loaded. */
  isImmediate: boolean;
};

export type Finding = {
  kind: FindingKind;
  /** Of all places, as only the first ones are listed. */
  count: number;
  places: FindingPlace[];
};

/**
 * GET /api/apworlds/:id/report. Only for the admin. What the code of a file could do,
 * which is where to look, and not proof of anything.
 */
export type ApworldReport = {
  findings: Finding[];
  /** Websites and servers that the code mentions. */
  addresses: string[];
  fileCount: number;
  codeFileCount: number;
  codeLineCount: number;
  /** SHA-256, to compare it with the author's own file. */
  checksum: string;
};

/** GET /api/roms. Only for the admin. */
export type Rom = {
  id: string;
  name: string;
  /** What Archipelago calls the file. */
  fileName: string;
  games: string[];
  isPresent: boolean;
};

/** GET /api/rooms/current */
export type CurrentRoomResponse = {
  /** Null when there is none, or it is locked. */
  room: RoomDetails | null;
  /** Whether there is one, but this browser has to enter its password first. */
  isLocked: boolean;
};

/** POST /api/rooms/current/unlock, with the password of the room. */
export type RoomUnlock = { password: string };

/** GET /api/rooms/:id/details gives the admin those of any room. */
export type RoomDetails = {
  id: string;
  name: string;
  state: RoomState;
  /** What it is, is only in the settings for the admin. */
  hasPassword: boolean;
  /** Whether players can set a password for their slot. */
  slotPasswords: boolean;
  /** Null once there is a game. */
  lobby: RoomLobby | null;
  version: string;
  players: RoomPlayer[];
  /** Null for everyone but the admin. */
  management: RoomManagement | null;
};

export type RoomManagement = {
  settings: RoomSettings;
  /** Files that belong to no player, and the spoiler. */
  otherFiles: RoomFile[];
};

/** PATCH /api/rooms/:id */
export type RoomChange = {
  name?: string;
  gamesPerPlayer?: number;
  settings?: RoomSettings;
};

export const ITEM_NAME_MAX = 200;
/** POST /api/rooms/:id/players/:slot/action */
export type PlayerAction =
  | { action: "release" | "collect" | "free-hint" }
  /** Gives it, or tells where it is. */
  | { action: "item" | "hint"; item: string };
/** What the server printed. */
export type PlayerActionResponse = { answer: string[] };

/** What to tell a Discord channel. */
export const DISCORD_NEWS = ["goals", "hints", "items"] as const;
export type DiscordNews = (typeof DISCORD_NEWS)[number];
/** GET /api/discord. Only for the admin. */
export type DiscordResponse = {
  /** The address itself stays on the server, as it lets anyone post there. */
  isConnected: boolean;
  news: DiscordNews[];
};
/** PUT /api/discord. DELETE disconnects it. */
export type DiscordChange = {
  /** Left out to keep the one that is there. */
  webhook?: string;
  news: DiscordNews[];
};

/** POST /api/rooms/:id/state */
export type RoomStateChange = { action: "start" | "stop" | "restart" };

export type LogLine = {
  /** Sorts by time, and says where to go on reading. */
  id: string;
  text: string;
};

/** GET /api/rooms/:id/log?after= */
export type LogResponse = { lines: LogLine[] };

export const BACKUP_REASONS = ["auto", "manual", "restore"] as const;
export type BackupReason = (typeof BACKUP_REASONS)[number];

export type Backup = {
  name: string;
  /** ISO 8601. */
  createdAt: string;
  reason: BackupReason;
  size: number;
};

/** GET /api/rooms/:id/backups */
export type BackupsResponse = { backups: Backup[] };

/** The body of every failed request. */
export type ErrorResponse = { message: string };
