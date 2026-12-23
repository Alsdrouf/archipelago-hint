import {
  Kysely,
  PostgresDialect,
  type Generated,
  type JSONColumnType,
} from "kysely";
import { Pool } from "pg";

import type {
  ApworldState,
  AuditAction,
  Role,
  RoomSettings,
} from "../contract.js";
import type { GameInfo } from "../runner/protocol.js";

/** The part of Better Auth's user table that this app reads and writes itself. */
type UserTable = {
  id: string;
  name: string;
  /** A made-up one, see placeholderEmail. */
  email: string;
  /** Lower case, for signing in. */
  username: string;
  /** As it was typed when signing up. */
  displayUsername: string;
  role: Role;
  banned: boolean | null;
  twoFactorEnabled: boolean | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Of Better Auth: a password, or an account of another website. */
type AccountTable = {
  id: string;
  /** Who it is there. For a password, the same as userId. */
  accountId: string;
  providerId: string;
  userId: string;
  password: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Of Better Auth. */
type PasskeyTable = {
  id: string;
  userId: string;
  name: string | null;
  createdAt: Date | null;
};

/** Of Better Auth: the secrets behind the codes. */
type TwoFactorTable = { userId: string };

type RoomTable = {
  id: string;
  name: string;
  port: number;
  /** Null when the account was deleted. */
  ownerId: string | null;
  /** False when a moderator stopped it, so that nobody else can wake it. */
  enabled: boolean;
  isPublic: Generated<boolean>;
  /** The game is empty until the last one. */
  stage: Generated<"lobby" | "generating" | "game">;
  gamesPerPlayer: Generated<number>;
  /** Null when nobody tried to make the game yet. */
  generation: JSONColumnType<{
    /** Whose games they are, in order. */
    userIds: string[];
    /** Why it failed, and what Archipelago printed. */
    problem: string | null;
    log: string | null;
  }> | null;
  game: JSONColumnType<GameInfo>;
  settings: JSONColumnType<RoomSettings>;
  createdAt: Generated<Date>;
  lastActiveAt: Generated<Date>;
};

/** Whom an admin allows to manage a room, besides its owner. */
type RoomModeratorTable = { roomId: string; userId: string };

/** Which account plays which slot. */
type RoomPlayerTable = { roomId: string; slot: number; userId: string };

/** The settings of one game that a player added in a lobby. */
type RoomEntryTable = {
  id: Generated<number>;
  roomId: string;
  userId: string;
  name: string;
  game: string;
  yaml: string;
  isReady: Generated<boolean>;
};

/** An .apworld file that someone sent. The runner has the file. */
type ApworldTable = {
  id: string;
  /** Null when the account was deleted. */
  userId: string | null;
  /** The name of its Python module, and so of the file. */
  module: string;
  game: string | null;
  version: string | null;
  requirements: JSONColumnType<string[]>;
  size: number;
  state: Generated<ApworldState>;
  note: string | null;
  createdAt: Generated<Date>;
};

/** Names rather than ids, as they have to outlive what they are about. */
type AuditTable = {
  id: Generated<number>;
  createdAt: Generated<Date>;
  actor: string;
  action: AuditAction;
  target: string;
  detail: string | null;
};

export type Database = {
  user: UserTable;
  account: AccountTable;
  passkey: PasskeyTable;
  twoFactor: TwoFactorTable;
  room: RoomTable;
  roomModerator: RoomModeratorTable;
  roomPlayer: RoomPlayerTable;
  roomEntry: RoomEntryTable;
  apworld: ApworldTable;
  audit: AuditTable;
};

/** NestJS can't inject by type here, as Kysely's is generic. */
export const DATABASE = Symbol("DATABASE");

export function openDatabase(url: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url }) }),
  });
}
