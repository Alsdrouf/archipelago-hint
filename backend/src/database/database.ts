import {
  Kysely,
  PostgresDialect,
  type Generated,
  type JSONColumnType,
} from "kysely";
import { Pool } from "pg";

import type { Role, RoomSettings } from "../contract.js";
import type { GameInfo } from "../runner/protocol.js";

/** The part of Better Auth's user table that this app reads and writes itself. */
type UserTable = {
  id: string;
  /** Lower case, for signing in. */
  username: string;
  /** As it was typed when signing up. */
  displayUsername: string;
  role: Role;
  banned: boolean | null;
  createdAt: Date;
  updatedAt: Date;
};

type RoomTable = {
  id: string;
  name: string;
  port: number;
  /** Null when the account was deleted. */
  ownerId: string | null;
  /** False when a moderator stopped it, so that nobody else can wake it. */
  enabled: boolean;
  isPublic: Generated<boolean>;
  game: JSONColumnType<GameInfo>;
  settings: JSONColumnType<RoomSettings>;
  createdAt: Generated<Date>;
  lastActiveAt: Generated<Date>;
};

/** Whom an admin allows to manage a room, besides its owner. */
type RoomModeratorTable = { roomId: string; userId: string };

/** Which account plays which slot. */
type RoomPlayerTable = { roomId: string; slot: number; userId: string };

export type Database = {
  user: UserTable;
  room: RoomTable;
  roomModerator: RoomModeratorTable;
  roomPlayer: RoomPlayerTable;
};

/** NestJS can't inject by type here, as Kysely's is generic. */
export const DATABASE = Symbol("DATABASE");

export function openDatabase(url: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url }) }),
  });
}
