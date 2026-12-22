/**
 * What the API and the website send each other. The website imports these types
 * straight from here, so this file must not import anything.
 */

export const ROLES = ["user", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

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
};

export type ManagedUser = Account & {
  blocked: boolean;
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
