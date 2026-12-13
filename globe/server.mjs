import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOrCreateToken, tokenMatches } from '../bridge/token.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 4 * 1024;

export function createServer({ token, globe, run, publicDir }) {
  return http.createServer(async (req, res) => {
    const send = (code, body = '', headers = {}) => {
      res.writeHead(code, { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', ...headers });
      res.end(body);
    };
    try {
      const url = URL.parse(req.url, 'http://x');
      if (!url) return send(404);
      const parts = url.pathname.split('/'); // ['', token, ...rest]
      if (parts[0] !== '' || !tokenMatches(token, parts[1])) return send(404);
      const route = parts.slice(2).join('/');
      if (parts.length === 2 && req.method === 'GET') return send(301, '', { Location: `/${parts[1]}/` });
      if (req.method === 'GET' && route === '') {
        return send(200, readFileSync(join(publicDir, 'index.html')), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      if (req.method === 'GET' && route === 'frame') {
        const ac = new AbortController();
        res.on('close', () => { if (!res.writableFinished) ac.abort(); });
        const f = await globe.frame(Number(url.searchParams.get('after')) || 0, { signal: ac.signal });
        if (!f) return send(204);
        return send(200, f.jpeg, { 'Content-Type': 'image/jpeg', 'X-Frame': String(f.n) });
      }
      if (req.method !== 'POST' || route !== 'do') return send(404);

      let size = 0;
      const chunks = [];
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) return send(413, '', { Connection: 'close' });
        chunks.push(c);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400); }
      if (!body || typeof body !== 'object') return send(400);
      const out = await run(body);
      if (!out) return send(400);
      return send(200, JSON.stringify(out), { 'Content-Type': 'application/json' });
    } catch {
      if (!res.headersSent) send(500); else res.end();
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const port = Number(opt('--port', 8788));
  const gev = opt('--gev', 'http://localhost:4180');
  const fail = (msg) => { console.error(msg); process.exit(1); };

  const up = await fetch(gev, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  if (!up) fail(`God's Eye View is not running at ${gev}`);

  const token = loadOrCreateToken(join(here, '.token'));
  let globe;
  // playwright-core is only needed here, so tests and CI can import this file without it
  const { startGlobe } = await import('./globe.mjs');
  const { createCommands } = await import('./commands.mjs');
  const onExit = async (reason) => {
    console.error(`Globe stopped: ${reason}`);
    await globe?.close().catch(() => {});
    process.exit(1);
  };
  globe = await startGlobe({ url: gev, onExit }).catch((e) => fail(`Could not start the globe: ${e.message}`));
  const server = createServer({ token, globe, run: createCommands(globe), publicDir: join(here, 'public') });
  server.on('error', async (e) => {
    await globe.close().catch(() => {});
    if (e.code !== 'EADDRINUSE') throw e;
    fail(`Port ${port} is already in use. Is the globe server already running? Stop it, or close what uses the port.`);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Globe ready (${globe.renderer})`);
    console.log(`Open https://<your-funnel-host>/${token}/ (run: tailscale funnel ${port})`);
  });
  process.on('SIGINT', async () => {
    await globe.close().catch(() => {});
    process.exit(0);
  });
}
