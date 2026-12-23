/**
 * What the API and the website send each other. The website imports these types
 * straight from here, so this file must not import anything.
 */

export const APP_NAME = "Archipelago Hint";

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
    "room.cancel",
    "room.start",
    "room.stop",
    "room.restart",
    "room.command",
    "room.back-up",
    "room.restore",
    "room.open",
    "room.delete",
  ],
  players: ["player.add", "player.change", "player.remove"],
  games: [
    "apworld.add",
    "apworld.approve",
    "apworld.refuse",
    "apworld.remove",
    "rom.add",
    "rom.remove",
  ],
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export type AuditAction = (typeof AUDIT_KINDS)[AuditKind][number];

export type AuditActor = "admin" | "player";

export type AuditEntry = {
  id: number;
  /** ISO 8601. */
  createdAt: string;
  actor: AuditActor;
  action: AuditAction;
  /** The name of what it was done to. */
  target: string;
  detail: string | null;
};

/** GET /api/audit?search=&kind=&page= */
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
};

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

export type RoomPlayer = {
  slot: number;
  name: string;
  game: string;
  files: RoomFile[];
  /** Whether its settings came from the browser that asks. */
  isOwn: boolean;
};

/** GET /api/rooms. Only for the admin. */
export type RoomSummary = {
  id: string;
  name: string;
  state: RoomState;
  /** The one that people can play. The others are kept for later. */
  isCurrent: boolean;
  playerCount: number;
  /** ISO 8601. */
  createdAt: string;
  lastActiveAt: string;
};

export const GAMES_PER_PLAYER_MAX = 10;
/** The settings of one game, in characters. */
export const YAML_MAX = 200_000;

/** The settings that a player added for one game. */
export type LobbyEntry = {
  id: number;
  name: string;
  game: string;
  isReady: boolean;
  /** Whether it came from the browser that asks. */
  isOwn: boolean;
};

export type RoomLobby = {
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
  previous: PreviousRoom;
};

/** GET /api/rooms/:id/entries/:entry, and the body to add or replace one. */
export type EntryYaml = { yaml: string };

/** PUT /api/rooms/:id/entries/:entry/ready */
export type ReadyChange = { isReady: boolean };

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

/** GET /api/rooms/current. Null when there is none. */
export type CurrentRoomResponse = { room: RoomDetails | null };

export type RoomDetails = {
  id: string;
  name: string;
  state: RoomState;
  password: string;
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
