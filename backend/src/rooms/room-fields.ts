import * as z from "zod";

import { GAMES_PER_PLAYER_MAX, ROOM_NAME_MAX } from "../contract.js";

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
