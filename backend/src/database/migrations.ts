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
  "002-lobbies": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .alterTable("room")
        // Every room so far has a game.
        .addColumn("stage", "text", (column) =>
          column.notNull().defaultTo("game"),
        )
        .addColumn("gamesPerPlayer", "integer", (column) =>
          column.notNull().defaultTo(1),
        )
        .addColumn("generation", "jsonb")
        .execute();
      await database.schema
        .createTable("roomEntry")
        .addColumn("id", "serial", (column) => column.primaryKey())
        .addColumn("roomId", "text", (column) =>
          column.notNull().references("room.id").onDelete("cascade"),
        )
        .addColumn("userId", "text", (column) =>
          column.notNull().references("user.id").onDelete("cascade"),
        )
        .addColumn("name", "text", (column) => column.notNull())
        .addColumn("game", "text", (column) => column.notNull())
        .addColumn("yaml", "text", (column) => column.notNull())
        .addColumn("isReady", "boolean", (column) =>
          column.notNull().defaultTo(false),
        )
        .execute();
      await database.schema
        .createIndex("roomEntry_roomId")
        .on("roomEntry")
        .column("roomId")
        .execute();
    },
  },
  "003-apworlds": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .createTable("apworld")
        .addColumn("id", "text", (column) => column.primaryKey())
        .addColumn("userId", "text", (column) =>
          column.references("user.id").onDelete("set null"),
        )
        .addColumn("module", "text", (column) => column.notNull())
        .addColumn("game", "text")
        .addColumn("version", "text")
        .addColumn("requirements", "jsonb", (column) => column.notNull())
        .addColumn("size", "integer", (column) => column.notNull())
        .addColumn("state", "text", (column) =>
          column.notNull().defaultTo("pending"),
        )
        .addColumn("note", "text")
        .addColumn("createdAt", "timestamptz", (column) =>
          column.notNull().defaultTo(sql`now()`),
        )
        .execute();
    },
  },
  "004-audit": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .createTable("audit")
        .addColumn("id", "serial", (column) => column.primaryKey())
        .addColumn("createdAt", "timestamptz", (column) =>
          column.notNull().defaultTo(sql`now()`),
        )
        .addColumn("actor", "text", (column) => column.notNull())
        .addColumn("action", "text", (column) => column.notNull())
        .addColumn("target", "text", (column) => column.notNull())
        .addColumn("detail", "text")
        .execute();
      await database.schema
        .createIndex("audit_createdAt")
        .on("audit")
        .column("createdAt")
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
