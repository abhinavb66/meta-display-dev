// The real glasses page and server with a fake globe: one still picture, commands echo their name.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';

const jpeg = readFileSync(new URL('frame.jpg', import.meta.url));

export const server = createServer({
  token: 'dev',
  globe: { frame: async (after, { signal }) => (after < 1 ? { n: 1, jpeg } : sleep(10000, null, { signal }).catch(() => null)) },
  run: async ({ cmd }) => ({ ok: true, text: cmd }),
  publicDir: fileURLToPath(new URL('../public', import.meta.url)),
});

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  server.listen(8798, '127.0.0.1', () => console.log('http://127.0.0.1:8798/dev/'));
}
