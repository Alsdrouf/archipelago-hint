import * as z from "zod";

import {
  COMMAND_MAX,
  HINT_MINUTES_MAX,
  RELEASE_MODES,
  REMAINING_MODES,
  ROOM_PASSWORD_MAX,
  SLOT_PASSWORD_MIN,
  type SlotPasswordChange,
  type RoomSettings,
} from "../contract.js";

const hintMinutes = z.number().int().min(0).max(HINT_MINUTES_MAX).default(0);

/** Printable, so that text can't add lines to the server's console. */
export const oneLine: RegExp = /^\P{C}*$/u;

export const roomSettings: z.ZodType<RoomSettings> = z.strictObject({
  password: z
    .string()
    .max(ROOM_PASSWORD_MAX)
    .regex(oneLine, "can't have line breaks"),
  hintCost: z.number().int().min(0).max(100),
  releaseMode: z.enum(RELEASE_MODES),
  collectMode: z.enum(RELEASE_MODES),
  remainingMode: z.enum(REMAINING_MODES),
  freeHintMinutes: hintMinutes,
  stuckHintMinutes: hintMinutes,
  slotPasswords: z.boolean().default(false),
});

/** That a player chooses for their slot. */
export const slotPassword: z.ZodType<string> = z
  .string()
  .min(SLOT_PASSWORD_MIN)
  .max(ROOM_PASSWORD_MAX)
  .regex(oneLine, "can't have line breaks");

export const slotPasswordBody: z.ZodType<SlotPasswordChange> = z.strictObject({
  password: slotPassword.nullable(),
  current: z.string().max(ROOM_PASSWORD_MAX).optional(),
});

export const commandBody: z.ZodType<{ command: string }> = z.strictObject({
  command: z
    .string()
    .trim()
    .min(1)
    .max(COMMAND_MAX)
    .regex(oneLine, "can't have line breaks"),
});
