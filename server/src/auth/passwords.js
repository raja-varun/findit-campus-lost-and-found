import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const keyLength = 64;
const algorithm = 'scrypt-v1';

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, keyLength, options);
  return `${algorithm}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, passwordHash) {
  const parts = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(passwordHash ?? '');
  const salt = parts ? Buffer.from(parts[1], 'hex') : Buffer.alloc(16);
  const expected = parts ? Buffer.from(parts[2], 'hex') : Buffer.alloc(keyLength);
  const actual = await deriveKey(password, salt, keyLength, options);
  const matches = timingSafeEqual(actual, expected);
  return parts !== null && matches;
}
