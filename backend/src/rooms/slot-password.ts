import { randomBytes, scrypt } from "node:crypto";

/**
 * Only this is kept of the password of a slot. The room's server checks it, see
 * room/slot_passwords.py, which has to use the same numbers.
 */
export async function hashSlotPassword(password: string): Promise<string> {
  const salt: Buffer = randomBytes(16);
  const hash: Buffer = await new Promise<Buffer>((resolve, reject): void => {
    scrypt(
      password,
      salt,
      32,
      { N: 2 ** 14, r: 8, p: 1 },
      (error: Error | null, key: Buffer): void => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
  return `${salt.toString("base64url")}:${hash.toString("base64url")}`;
}
