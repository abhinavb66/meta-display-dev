// Run: node ha/dev/mock-ha.mjs
// then open http://127.0.0.1:8124/ha/#url=http%3A%2F%2F127.0.0.1%3A8124&token=dev
// shortcut: dev-only fake of the HA REST + WebSocket API (text frames under 64 KiB only, one fixed token), not for production.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const web = resolve(root, 'ha'); // only this folder is served
const port = Number(process.argv[2]) || 8124;
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json' };

const server = createServer(async (req, res) => {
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
    if (req.method === 'GET' && pathname.startsWith('/api/history/period/')) {
      // synthetic 7 days, hourly: pothos 70 -> ~58; calathea 30 -> 15 with a watering jump (to 60) near the start
      const ids = (new URL(req.url, 'http://x').searchParams.get('filter_entity_id') ?? '').split(',');
      const gen = (id, f) => [...Array(169).keys()].map((h) => ({ ...(h ? {} : { entity_id: id }),
        state: String(Math.round(f(h / 168) * 10) / 10), last_changed: new Date(Date.now() - (168 - h) * 3600e3).toISOString() }));
      const wave = (base, amp, noise) => (x) => base + amp * Math.sin(x * 14 * Math.PI) + noise * Math.sin(x * 97);
      const series = { 'sensor.zbeacon_th01_temperature': wave(21, 1.5, 0.3), 'sensor.zbeacon_th01_humidity': wave(48, 6, 1.5),
        'sensor.zbeacon_th02_temperature': wave(22.5, 1.2, 0.3), 'sensor.zbeacon_th02_humidity': wave(42, 5, 1.5), 'sensor.pothos_soil_moisture': (x) => 70 - 12 * x,
        'sensor.calthea_soil_moisture': (x) => (x < 0.1 ? 30 - 15 * x : 60 - 45 * (x - 0.1) / 0.9) };
      return res.writeHead(200, json).end(JSON.stringify(ids.filter((i) => series[i]).map((i) => gen(i, series[i]))));
    }
    if (req.method === 'POST' && pathname === '/api/conversation/process') {
      let body = '';
      for await (const c of req) body += c;
      let text = '';
      try { text = String(JSON.parse(body).text ?? ''); } catch {}
      console.log('assist', text);
      return res.writeHead(200, json).end(JSON.stringify({ response: { speech: { plain: { speech: `Mock Assist: ${text}` } }, response_type: 'action_done' } }));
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
});

// Minimal RFC 6455 server for /api/websocket: client text frames in (masked), text frames out (unmasked).
const frame = (obj) => {
  const b = Buffer.from(JSON.stringify(obj)), n = b.length;
  return Buffer.concat([Buffer.from(n < 126 ? [0x81, n] : [0x81, 126, n >> 8, n & 255]), b]);
};
server.on('upgrade', (req, sock) => {
  if (new URL(req.url, 'http://x').pathname !== '/api/websocket') return sock.destroy();
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const send = (o) => sock.write(frame(o));
  let timer = null, buf = Buffer.alloc(0);
  const states = async () => JSON.parse(await readFile(resolve(root, 'ha/dev/states.json')));
  const onMsg = async (m) => {
    if (m.type === 'auth') return send(m.access_token === 'dev' ? { type: 'auth_ok', ha_version: 'mock' } : { type: 'auth_invalid', message: 'Invalid access token' });
    if (m.type === 'get_states') return send({ id: m.id, type: 'result', success: true, result: await states() });
    if (m.type === 'subscribe_events') {
      send({ id: m.id, type: 'result', success: true, result: null });
      const id = 'sensor.zbeacon_th02_temperature';
      let cur = (await states()).find((s) => s.entity_id === id);
      timer = setInterval(() => {
        cur = { ...cur, state: (Number(cur.state) + (Math.random() < 0.5 ? -0.1 : 0.1)).toFixed(1) };
        send({ id: m.id, type: 'event', event: { event_type: 'state_changed', data: { entity_id: id, new_state: cur } } });
      }, 3000);
    }
  };
  sock.on('data', (d) => {
    try { onData(d); } catch { sock.destroy(); }
  });
  const onData = (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 127, off = 2;
      if (!(buf[1] & 128) || len === 127) throw new Error('unmasked or 64-bit frame');
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), op = buf[0] & 15;
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len).map((x, i) => x ^ mask[i % 4]));
      buf = buf.subarray(off + 4 + len);
      if (op === 8) return sock.end(Buffer.from([0x88, 0]));
      if (op === 1) onMsg(JSON.parse(data.toString())).catch(() => {});
    }
  };
  const end = () => clearInterval(timer);
  sock.on('close', end); sock.on('error', end);
  send({ type: 'auth_required', ha_version: 'mock' });
});
server.listen(port, '127.0.0.1', () => console.log(`mock HA on http://127.0.0.1:${port}`));
