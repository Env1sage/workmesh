import { argon2, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = (password: string, nonce: Buffer) =>
  promisify(argon2)('argon2id', { message: password.normalize('NFKC'), nonce, parallelism: 1, tagLength: 32, memory: 19_456, passes: 2 });

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64url')}.${(await derive(password, salt)).toString('base64url')}`;
}

const DECOY = `${randomBytes(16).toString('base64url')}.${randomBytes(32).toString('base64url')}`;

/** Takes the same time whether or not there is a stored password, so an answer never shows which addresses exist. */
export async function passwordMatches(password: string, stored: string | undefined) {
  const [salt, hash] = (stored ?? DECOY).split('.').map((part) => Buffer.from(part, 'base64url'));
  return timingSafeEqual(await derive(password, salt!), hash!) && stored !== undefined;
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Easy to read out: four groups of four, without letters that look alike. */
export const newPassword = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
