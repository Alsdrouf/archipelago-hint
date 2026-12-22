import { sql, type Kysely } from "kysely";
import {
  Migrator,
  type Migration,
  type MigrationProvider,
} from "kysely/migration";

import type { Database } from "./database.js";

// Never change one that was released. Add a new one instead.
const MIGRATIONS: Record<string, Migration> = {
  "001-rooms": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .createTable("room")
        .addColumn("id", "text", (column) => column.primaryKey())
        .addColumn("name", "text", (column) => column.notNull())
        .addColumn("port", "integer", (column) => column.notNull().unique())
        .addColumn("ownerId", "text", (column) =>
          column.references("user.id").onDelete("set null"),
        )
        .addColumn("enabled", "boolean", (column) => column.notNull())
        .addColumn("isPublic", "boolean", (column) =>
          column.notNull().defaultTo(false),
        )
        .addColumn("game", "jsonb", (column) => column.notNull())
        .addColumn("settings", "jsonb", (column) => column.notNull())
        .addColumn("createdAt", "timestamptz", (column) =>
          column.notNull().defaultTo(sql`now()`),
        )
        .addColumn("lastActiveAt", "timestamptz", (column) =>
          column.notNull().defaultTo(sql`now()`),
        )
        .execute();
      await database.schema
        .createTable("roomModerator")
        .addColumn("roomId", "text", (column) =>
          column.notNull().references("room.id").onDelete("cascade"),
        )
        .addColumn("userId", "text", (column) =>
          column.notNull().references("user.id").onDelete("cascade"),
        )
        .addPrimaryKeyConstraint("roomModerator_pk", ["roomId", "userId"])
        .execute();
      await database.schema
        .createTable("roomPlayer")
        .addColumn("roomId", "text", (column) =>
          column.notNull().references("room.id").onDelete("cascade"),
        )
        .addColumn("slot", "integer", (column) => column.notNull())
        .addColumn("userId", "text", (column) =>
          column.notNull().references("user.id").onDelete("cascade"),
        )
        .addPrimaryKeyConstraint("roomPlayer_pk", ["roomId", "slot"])
        .execute();
    },
  },
};

const provider: MigrationProvider = {
  getMigrations: () => Promise.resolve(MIGRATIONS),
};

/** Makes or updates this app's own tables. Those of Better Auth come first. */
export async function migrateDatabase(
  database: Kysely<Database>,
): Promise<void> {
  const { error } = await new Migrator({
    db: database,
    provider,
  }).migrateToLatest();
  if (error !== undefined) {
    throw error instanceof Error ? error : new Error("The migration failed.");
  }
}
