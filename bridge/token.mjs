import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export function loadOrCreateToken(path) {
  if (existsSync(path)) {
    const t = readFileSync(path, 'utf8').trim();
    if (/^[A-Za-z0-9_-]{43}$/.test(t)) return t;
  }
  const t = randomBytes(32).toString('base64url');
  writeFileSync(path, t + '\n');
  return t;
}

export function tokenMatches(expected, given) {
  if (typeof given !== 'string' || !expected) return false;
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
