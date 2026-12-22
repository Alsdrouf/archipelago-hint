import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

import type { Role } from "../contract.js";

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

export type Database = { user: UserTable };

/** NestJS can't inject by type here, as Kysely's is generic. */
export const DATABASE = Symbol("DATABASE");

export function openDatabase(url: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url }) }),
  });
}
