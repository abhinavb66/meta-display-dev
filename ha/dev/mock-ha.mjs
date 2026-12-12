// Run: node ha/dev/mock-ha.mjs
// then open http://127.0.0.1:8124/ha/#url=http%3A%2F%2F127.0.0.1%3A8124&token=dev
// shortcut: dev-only fake of the HA REST API (no WebSocket, one fixed token), not for production.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const web = resolve(root, 'ha'); // only this folder is served
const port = Number(process.argv[2]) || 8124;
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json' };

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');

  if (pathname.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(200).end();
    if (req.headers.authorization !== 'Bearer dev') return res.writeHead(401).end();
    const json = { 'Content-Type': 'application/json' };
    if (req.method === 'GET' && pathname === '/api/states') {
      return res.writeHead(200, json).end(await readFile(resolve(root, 'ha/dev/states.json')));
    }
    if (req.method === 'POST' && pathname.startsWith('/api/services/')) {
      console.log('service call', pathname.slice('/api/services/'.length));
      return res.writeHead(200, json).end('[]');
    }
    return res.writeHead(404).end();
  }

  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return res.writeHead(400).end(); }
  if (!rel.startsWith('/ha/')) return res.writeHead(404).end();
  let file = resolve(web, '.' + rel.slice(3));
  if (rel.endsWith('/')) file = resolve(file, 'index.html');
  if (file !== web && !file.startsWith(web + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`mock HA on http://127.0.0.1:${port}`));
