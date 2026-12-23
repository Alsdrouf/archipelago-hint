/**
 * What the API and the website send each other. The website imports these types
 * straight from here, so this file must not import anything.
 */

export const ROLES = ["user", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const APP_NAME = "Archipelago Hint";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const USERNAME_PATTERN: RegExp = /^[\w.-]+$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Other websites that people can sign in with. */
export const SIGN_IN_PROVIDERS = ["google", "discord"] as const;
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number];
export const PASSKEY_NAME_MAX = 60;

export type Account = {
  id: string;
  username: string;
  role: Role;
};

/** Where the rooms of this website are, for game clients. */
export type RoomAddresses = {
  domain: string;
  firstPort: number;
  lastPort: number;
};

/** GET /api/account */
export type AccountResponse = {
  /** Null when nobody is signed in. */
  account: Account | null;
  rooms: RoomAddresses;
  /** What this website offers, besides a password. */
  signIn: { providers: SignInProvider[]; hasPasskeys: boolean };
};

export type Passkey = {
  id: string;
  name: string;
  /** ISO 8601. */
  createdAt: string | null;
};

/** GET /api/account/sign-in-methods */
export type SignInMethods = {
  hasPassword: boolean;
  /** Whether it asks for a code after the password. */
  hasTwoFactor: boolean;
  providers: SignInProvider[];
  passkeys: Passkey[];
};

/** POST /api/auth/sign-in/username and others. */
export type SignInResponse = {
  /** Then a code has to be entered first. */
  twoFactorRedirect?: boolean;
};

/** POST /api/auth/sign-in/social and /api/auth/link-social */
export type ProviderResponse = { url: string };

/** POST /api/auth/two-factor/enable */
export type TwoFactorSetup = { totpURI: string; backupCodes: string[] };

/** POST /api/auth/two-factor/generate-backup-codes */
export type BackupCodesResponse = { backupCodes: string[] };

export type ManagedUser = Account & {
  blocked: boolean;
  hasTwoFactor: boolean;
  /** ISO 8601. */
  createdAt: string;
};

/** GET /api/users?search=&page= */
export type UsersResponse = {
  users: ManagedUser[];
  /** How many match the search, over all pages. */
  total: number;
  pageSize: number;
};

/** PATCH /api/users/:id */
export type UserChange = { role?: Role; blocked?: boolean };

/** POST /api/users/:id/reset-password */
export type ResetPasswordResponse = { password: string };

/** What the log of the admins has, by what it is about. */
export const AUDIT_KINDS = {
  accounts: [
    "account.create",
    "account.rename",
    "account.role",
    "account.block",
    "account.unblock",
    "account.reset-password",
    "account.two-factor-off",
    "account.delete",
  ],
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
    "room.add-moderator",
    "room.remove-moderator",
    "room.delete",
  ],
  games: [
    "apworld.add",
    "apworld.approve",
    "apworld.reject",
    "apworld.remove",
    "rom.add",
    "rom.remove",
  ],
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export type AuditAction = (typeof AUDIT_KINDS)[AuditKind][number];

export type AuditEntry = {
  id: number;
  /** ISO 8601. */
  createdAt: string;
  /** The username at that time. */
  actor: string;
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
  /** A moderator stopped it, so it only starts when they do. */
  | "stopped"
  /** It ended by itself. Its log says why. */
  | "crashed";

export type RoomFile = { name: string; size: number };

export type RoomPlayer = {
  slot: number;
  name: string;
  game: string;
  files: RoomFile[];
  /** The account that plays it. */
  account: { id: string; username: string } | null;
};

/** Which rooms to list. Only admins can list all of them. */
export const ROOM_VIEWS = ["mine", "public", "all"] as const;
export type RoomView = (typeof ROOM_VIEWS)[number];

/** GET /api/rooms?view= */
export type RoomSummary = {
  id: string;
  name: string;
  state: RoomState;
  port: number;
  /** Null when the account was deleted. */
  owner: string | null;
  playerCount: number;
  /** The slots of the account that asks. */
  ownSlots: string[];
  /** ISO 8601. */
  createdAt: string;
  lastActiveAt: string;
  /** Only for admins, while it runs. */
  memoryBytes: number | null;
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
  account: { id: string; username: string };
};

export type RoomLobby = {
  gamesPerPlayer: number;
  entries: LobbyEntry[];
  /** Why the last try to generate failed. */
  problem: string | null;
  /** What Archipelago printed then. Only for the people who manage the room. */
  log: string | null;
};

/** POST /api/rooms/lobby */
export type NewLobby = { name: string; gamesPerPlayer: number };

/** GET /api/rooms/:id/entries/:entry, and the body to add or replace one. */
export type EntryYaml = { yaml: string };

/** PUT /api/rooms/:id/ready */
export type ReadyChange = { isReady: boolean };

/** GET /api/games */
export type GameChoice = {
  name: string;
  /** False when it needs something that this website doesn't have. */
  isAvailable: boolean;
  /** Because a ROM is missing, which an admin could add. */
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

/** Added games wait for an admin, as they are programs. */
export const APWORLD_STATES = ["pending", "approved", "rejected"] as const;
export type ApworldState = (typeof APWORLD_STATES)[number];
/** The most that someone can have waiting. */
export const PENDING_APWORLDS_MAX = 5;
export const NOTE_MAX = 500;

/** GET /api/apworlds */
export type Apworld = {
  id: string;
  fileName: string;
  /** What it says itself. Null when it doesn't. */
  game: string | null;
  version: string | null;
  /** Python packages that it asks for. This website doesn't add any. */
  requirements: string[];
  size: number;
  state: ApworldState;
  /** What the admin said. */
  note: string | null;
  /** Null when the account no longer exists. */
  uploader: string | null;
  isOwn: boolean;
  createdAt: string;
  /** Why it can't be used, although it was approved. */
  problem: string | null;
};

/** POST /api/apworlds/:id/decision */
export type ApworldDecision = { isApproved: boolean; note?: string };

/** GET /api/roms. Only for admins. */
export type Rom = {
  id: string;
  name: string;
  /** What Archipelago calls the file. */
  fileName: string;
  games: string[];
  isPresent: boolean;
};

/** GET /api/rooms/:id */
export type RoomDetails = {
  id: string;
  name: string;
  state: RoomState;
  port: number;
  password: string;
  /** Null once there is a game. */
  lobby: RoomLobby | null;
  version: string;
  players: RoomPlayer[];
  /** Null for everyone who doesn't manage the room. */
  management: RoomManagement | null;
};

export type RoomManagement = {
  settings: RoomSettings;
  /** Everyone with an account sees it in the list. Otherwise it takes the link. */
  isPublic: boolean;
  owner: string | null;
  moderators: { id: string; username: string }[];
  /** Files that belong to no player, and the spoiler. */
  otherFiles: RoomFile[];
  /** Only admins choose who manages a room. */
  canChooseModerators: boolean;
  canDelete: boolean;
};

/** PATCH /api/rooms/:id */
export type RoomChange = {
  name?: string;
  isPublic?: boolean;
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
