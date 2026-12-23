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
  // One admin, one room that can be played, and players without accounts.
  "005-single-room": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema.dropTable("roomModerator").execute();
      for (const table of ["roomPlayer", "roomEntry"]) {
        await database.schema
          .alterTable(table)
          .dropConstraint(`${table}_userId_fkey`)
          .execute();
        await database.schema
          .alterTable(table)
          .renameColumn("userId", "playerId")
          .execute();
      }
      await sql`
        update room set generation = (generation - 'userIds')
          || jsonb_build_object('playerIds', generation -> 'userIds')
        where generation is not null
      `.execute(database);
      await database.schema
        .alterTable("room")
        .addColumn("isCurrent", "boolean", (column) =>
          column.notNull().defaultTo(false),
        )
        .dropColumn("port")
        .dropColumn("ownerId")
        .dropColumn("isPublic")
        .execute();
      await sql`
        update room set "isCurrent" = true
        where id = (select id from room order by "lastActiveAt" desc limit 1)
      `.execute(database);
      await database.schema
        .createIndex("room_isCurrent")
        .unique()
        .on("room")
        .column("isCurrent")
        .where(sql.ref("isCurrent"), "=", true)
        .execute();

      await sql`delete from apworld where state != 'approved'`.execute(
        database,
      );
      await database.schema
        .alterTable("apworld")
        .dropColumn("userId")
        .dropColumn("state")
        .dropColumn("note")
        .execute();

      await sql`
        delete from audit
        where action like 'account.%' or action like 'room.%-moderator'
          or action in ('apworld.approve', 'apworld.reject')
      `.execute(database);
      await sql`update audit set actor = 'admin'`.execute(database);

      // Only databases from before this have several accounts.
      const { rows } = await sql`
        select 1 from information_schema.columns
        where table_schema = current_schema()
          and table_name = 'user' and column_name = 'role'
      `.execute(database);
      if (rows.length === 0) return;
      // The first admin stays. The settings make another when there is none.
      await sql`
        delete from "user" where id is distinct from (
          select id from "user"
          where role = 'admin' and coalesce(banned, false) = false
            and exists (
              select 1 from account
              where "userId" = "user".id and "providerId" = 'credential'
            )
          order by "createdAt" limit 1
        )
      `.execute(database);
      await sql`
        delete from account where "providerId" != 'credential'
      `.execute(database);
    },
  },
  // Players can send .apworld files again, and the admin gets a report about them.
  "006-apworld-reports": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .alterTable("apworld")
        .addColumn("playerId", "text")
        // Those that are there were approved.
        .addColumn("state", "text", (column) =>
          column.notNull().defaultTo("approved"),
        )
        .addColumn("note", "text")
        .addColumn("report", "jsonb")
        .execute();
      await database.schema
        .alterTable("apworld")
        .alterColumn("state", (column) => column.setDefault("pending"))
        .execute();
    },
  },
  "007-hint-rules-and-discord": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await sql`
        update room set settings =
          '{"freeHintMinutes": 0, "stuckHintMinutes": 0}'::jsonb || settings
      `.execute(database);
      await database.schema
        .createTable("discord")
        // There is only one.
        .addColumn("id", "integer", (column) =>
          column
            .primaryKey()
            .defaultTo(1)
            .check(sql`id = 1`),
        )
        .addColumn("webhook", "text", (column) => column.notNull())
        .addColumn("news", "jsonb", (column) => column.notNull())
        .execute();
    },
  },
  "008-audit-count": {
    up: async (database: Kysely<unknown>): Promise<void> => {
      await database.schema
        .alterTable("audit")
        .addColumn("count", "integer", (column) =>
          column.notNull().defaultTo(1),
        )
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
