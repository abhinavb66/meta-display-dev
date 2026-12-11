import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOrCreateToken, tokenMatches } from './token.mjs';
import { createSession } from './session.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 64 * 1024;

export function createServer({ token, session, publicDir }) {
  return http.createServer(async (req, res) => {
    const send = (code, body = '', type) => {
      res.writeHead(code, {
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
        ...(type && { 'Content-Type': type }),
      });
      res.end(body);
    };
    const json = (code, obj) => send(code, JSON.stringify(obj), 'application/json');
    try {
      const url = new URL(req.url, 'http://x');
      const parts = url.pathname.split('/'); // ['', token, ...rest]
      if (parts[0] !== '' || !tokenMatches(token, parts[1])) return send(404);
      const route = parts.slice(2).join('/');
      if (parts.length === 2 && req.method === 'GET') {
        res.setHeader('Location', `/${parts[1]}/`);
        return send(301);
      }
      if (req.method === 'GET' && route === '') {
        return send(200, readFileSync(join(publicDir, 'index.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && route === 'state') {
        return json(200, session.state(Number(url.searchParams.get('since')) || 0));
      }
      if (req.method !== 'POST' || !['prompt', 'decide', 'stop'].includes(route)) return send(404);

      let size = 0;
      const chunks = [];
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) return send(413);
        chunks.push(c);
      }
      if (route === 'stop') {
        session.stop();
        return send(200);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400); }
      if (!body || typeof body !== 'object') return send(400);

      if (route === 'prompt') {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (text.length < 1 || text.length > 4000) return send(400);
        try { session.prompt(text); } catch (e) {
          return send(e.message === 'busy' ? 409 : 500);
        }
        return send(202);
      }
      // decide
      if (typeof body.id !== 'string' || typeof body.allow !== 'boolean') return send(400);
      return send(session.decide(body.id, body.allow) ? 200 : 404);
    } catch {
      if (!res.headersSent) send(500); else res.end();
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  // npm runs scripts inside bridge/, so resolve a relative --cwd from where the user typed the command
  const cwdArg = opt('--cwd');
  const cwd = cwdArg && resolve(process.env.INIT_CWD ?? process.cwd(), cwdArg);
  const port = Number(opt('--port') ?? 8787);
  if (!cwd) {
    console.error('Usage: node server.mjs --cwd <project dir> [--port 8787]');
    process.exit(1);
  }
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    console.error(`--cwd is not a folder: ${cwd}`);
    process.exit(1);
  }
  const token = loadOrCreateToken(join(here, '.token'));
  const server = createServer({ token, session: createSession({ cwd }), publicDir: join(here, 'public') });
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${port} is already in use. Is the bridge already running? Stop it, or close what uses the port.`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Claude starts in: ${cwd}`);
    console.log(`Open https://<your-funnel-host>/${token}/ (run: tailscale funnel ${port})`);
  });
}
