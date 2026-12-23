import * as z from "zod";

import {
  GAMES_PER_PLAYER_MAX,
  PREVIOUS_ROOM,
  ROOM_NAME_MAX,
  type PreviousRoom,
} from "../contract.js";

export const roomName: z.ZodType<string> = z
  .string()
  .trim()
  .min(1)
  .max(ROOM_NAME_MAX);

export const gamesPerPlayer: z.ZodType<number> = z
  .number()
  .int()
  .min(1)
  .max(GAMES_PER_PLAYER_MAX);

export const previousRoom: z.ZodType<PreviousRoom> = z.enum(PREVIOUS_ROOM);
