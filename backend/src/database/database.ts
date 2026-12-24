import {
  Kysely,
  PostgresDialect,
  type Generated,
  type JSONColumnType,
} from "kysely";
import { Pool } from "pg";

import type {
  ApworldReport,
  ApworldState,
  AuditAction,
  AuditActor,
  DiscordNews,
  RoomSettings,
} from "../contract.js";
import type { GameInfo } from "../runner/protocol.js";

/** The part of Better Auth's user table that this app reads and writes itself. */
type UserTable = {
  id: string;
  name: string;
  /** A made-up one, as Better Auth needs one. */
  email: string;
  /** Lower case, for signing in. */
  username: string;
  displayUsername: string;
  twoFactorEnabled: boolean | null;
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

type RoomTable = {
  id: string;
  name: string;
  /** False when the admin stopped it, so that nobody else can wake it. */
  enabled: boolean;
  /** The one that people can play. The others are kept for later. */
  isCurrent: Generated<boolean>;
  /** The game is empty until the last one. */
  stage: Generated<"lobby" | "generating" | "game">;
  gamesPerPlayer: Generated<number>;
  /** Null when nobody tried to make the game yet. */
  generation: JSONColumnType<{
    /** Whose games they are, in order. */
    playerIds: string[];
    /** Why it failed, and what Archipelago printed. */
    problem: string | null;
    log: string | null;
  }> | null;
  game: JSONColumnType<GameInfo>;
  settings: JSONColumnType<RoomSettings>;
  createdAt: Generated<Date>;
  /** The first time. */
  startedAt: Date | null;
  /** False for games from before the first start was recorded. */
  isStartKnown: Generated<boolean>;
  lastActiveAt: Generated<Date>;
};

/** A password that a player chose for their slot. */
type SlotPasswordTable = {
  roomId: string;
  slot: number;
  /** See slot-password.ts. */
  hash: string;
  /** Set by the admin, so it also counts when players can't set their own. */
  isForced: Generated<boolean>;
};

/**
 * Which browser plays which slot. A browser is known by a hash of its cookie,
 * so that the database doesn't say how to act as one.
 */
type RoomPlayerTable = { roomId: string; slot: number; playerId: string };

/** The settings of one game that a player added in a lobby. */
type RoomEntryTable = {
  id: Generated<number>;
  roomId: string;
  playerId: string;
  name: string;
  game: string;
  yaml: string;
  isReady: Generated<boolean>;
  /** For the slot once there is a game. See slot-password.ts. */
  passwordHash: string | null;
  /** Set by the admin, so it also counts when players can't set their own. */
  isForced: Generated<boolean>;
};

/** An .apworld file. The runner has the file itself. */
type ApworldTable = {
  id: string;
  /** The browser that sent it. Null for the admin. */
  playerId: string | null;
  state: Generated<ApworldState>;
  note: string | null;
  /** Null for those from before there were reports. */
  report: JSONColumnType<ApworldReport | null>;
  /** The name of its Python module, and so of the file. */
  module: string;
  game: string | null;
  version: string | null;
  requirements: JSONColumnType<string[]>;
  size: number;
  createdAt: Generated<Date>;
};

/** Names rather than ids, as they have to outlive what they are about. */
type AuditTable = {
  id: Generated<number>;
  createdAt: Generated<Date>;
  count: Generated<number>;
  actor: AuditActor;
  action: AuditAction;
  target: string;
  /** The id of the room, settings or game file. Null for others and older ones. */
  subjectId: string | null;
  /** The room that it happened in, while it exists. */
  roomId: string | null;
  detail: string | null;
};

/** Where to post what happens in the room. At most one row. */
type DiscordTable = {
  id: Generated<number>;
  webhook: string;
  news: JSONColumnType<DiscordNews[]>;
};

export type Database = {
  user: UserTable;
  passkey: PasskeyTable;
  room: RoomTable;
  roomPlayer: RoomPlayerTable;
  slotPassword: SlotPasswordTable;
  roomEntry: RoomEntryTable;
  apworld: ApworldTable;
  audit: AuditTable;
  discord: DiscordTable;
};

/** NestJS can't inject by type here, as Kysely's is generic. */
export const DATABASE = Symbol("DATABASE");

export function openDatabase(url: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url }) }),
  });
}
