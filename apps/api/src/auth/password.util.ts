import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import * as bcrypt from 'bcryptjs';

const KEY_LEN = 64;
const BCRYPT_ROUNDS = 12;
const BCRYPT_PREFIX_RE = /^\$2[aby]\$\d{2}\$/;

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export function isBcryptHash(stored: string): boolean {
  return BCRYPT_PREFIX_RE.test(stored);
}

export function needsPasswordRehash(stored: string): boolean {
  return !isBcryptHash(stored);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function hashLegacyScryptPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await deriveKey(password, salt)).toString('hex');
  return `${salt}:${derived}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (isBcryptHash(stored)) {
    return bcrypt.compare(password, stored);
  }

  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_LEN) return false;
  const actual = await deriveKey(password, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
