import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export function loadOrCreateToken(path) {
  if (existsSync(path)) return readFileSync(path, 'utf8').trim();
  const t = randomBytes(32).toString('base64url');
  writeFileSync(path, t + '\n');
  return t;
}

export function tokenMatches(expected, given) {
  if (typeof given !== 'string' || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}
