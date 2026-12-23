import { randomInt } from "node:crypto";

const ID_CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 16;

/** Nobody can guess it. Knowing it is what lets people see a room. */
export const newId = (): string =>
  Array.from({ length: ID_LENGTH }, (): string =>
    ID_CHARACTERS.charAt(randomInt(ID_CHARACTERS.length)),
  ).join("");
