import * as z from "zod";

import type { ApworldReport, PlayerGoal, RoomSettings } from "../contract.js";
import { roomSettings } from "../shared/room-schemas.js";

/** What read_game.py finds in an uploaded game. */
export type GameInfo = {
  seed: string;
  version: string;
  players: {
    slot: number;
    name: string;
    game: string;
    /** Missing in rooms from before goals were read. */
    goal?: PlayerGoal | null | undefined;
  }[];
  files: {
    name: string;
    slot: number | null;
    isSpoiler: boolean;
    size: number;
  }[];
  /** What its maker chose, to start with. */
  settings: RoomSettings;
};

export const gameInfo: z.ZodType<GameInfo> = z.object({
  seed: z.string(),
  version: z.string(),
  players: z.array(
    z.object({
      slot: z.number(),
      name: z.string(),
      game: z.string(),
      goal: z
        .object({
          goal: z.string().nullable(),
          related: z.array(z.object({ name: z.string(), value: z.string() })),
        })
        .nullish(),
    }),
  ),
  files: z.array(
    z.object({
      name: z.string(),
      slot: z.number().nullable(),
      isSpoiler: z.boolean(),
      size: z.number(),
    }),
  ),
  settings: roomSettings,
});

/** A container of a room, as the runner sees it. */
export type RoomContainer = {
  roomId: string;
  state: "running" | "ended" | "crashed";
  /** Null unless it crashed. */
  crash: { /** ISO 8601. */ at: string; isOutOfMemory: boolean } | null;
};

/** Something that went wrong in the runner, for the admin's log. */
export type Problem = { source: string; problem: string };

/** Hashes of the passwords that players chose, by slot. */
export type SlotPasswords = Record<string, string>;
const slot = z.string().regex(/^\d{1,6}$/);
export const slotPasswordHash: z.ZodString = z
  .string()
  .regex(/^[\w-]{22}:[\w-]{43}$/);
export const slotPasswords: z.ZodType<SlotPasswords> = z.record(
  slot,
  slotPasswordHash,
);

/** Where the gateway finds a room. */
export type RoomTarget = { host: string; port: number };

/** Room ids become folder and container names. */
export const roomId: z.ZodString = z.string().regex(/^[a-z0-9]{16}$/);
/** Without slashes, so that it can't lead to another folder. */
export const fileName: z.ZodString = z
  .string()
  .max(255)
  .regex(/^[^/\\\0]+$/)
  .refine((name: string): boolean => name !== "." && name !== "..");

/** The settings of a player that were checked, for one game. */
export type CheckedEntry = { name: string; game: string; yaml: string };

/** A game that the generator knows. */
export type CatalogGame = {
  name: string;
  /** Its files in the catalog, without their ends. */
  file: string;
  /** The .apworld that it comes from, or null for Archipelago's own. */
  module: string | null;
  version: string | null;
  isAvailable: boolean;
  /** Why it can't be made, in Archipelago's words. */
  problem: string | null;
  missingRoms: string[];
};

/** A ROM that games ask for. */
export type CatalogRom = {
  id: string;
  name: string;
  fileName: string;
  games: string[];
  isPresent: boolean;
};

export type Catalog = {
  games: CatalogGame[];
  roms: CatalogRom[];
  /** Why added games couldn't be loaded, by their module. */
  failures: Record<string, string>;
};

/** Its settings as text, or the description of its form. */
export type GameFile = "yaml" | "json";

/** What an .apworld says about itself. */
export type ApworldInfo = {
  module: string;
  game: string | null;
  version: string | null;
  /** Python packages that it asks for. */
  requirements: string[];
  size: number;
  report: ApworldReport;
};

export type Generation =
  | { state: "waiting" | "running" }
  | { state: "failed"; problem: string; log: string }
  | { state: "done"; game: GameInfo };
