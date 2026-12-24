import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const derive = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise<Buffer>((resolve, reject): void => {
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

/**
 * Only this is kept of the password of a slot. The room's server checks it, see
 * room/slot_passwords.py, which has to use the same numbers.
 */
export async function hashSlotPassword(password: string): Promise<string> {
  const salt: Buffer = randomBytes(16);
  const hash: Buffer = await derive(password, salt);
  return `${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export async function isSlotPassword(
  password: string,
  kept: string,
): Promise<boolean> {
  const [salt = "", hash = ""]: string[] = kept.split(":");
  const expected: Buffer = Buffer.from(hash, "base64url");
  const found: Buffer = await derive(password, Buffer.from(salt, "base64url"));
  return expected.length === found.length && timingSafeEqual(expected, found);
}
