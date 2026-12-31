import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStore } from './store.js';
import { createRooms } from './rooms.js';
import { cleanProfile } from '../shared/kits.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build';

export function createServer({ dataDir = process.env.DATA_DIR || path.join(root, 'data'), origins = process.env.ALLOWED_ORIGINS, ...roomOpts } = {}) {
  const app = express(), server = http.createServer(app);
  const store = createStore(dataDir), rooms = createRooms(store, roomOpts);
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' }); next(); });
  const three = path.join(root, 'node_modules/three/build');
  if (fs.existsSync(three)) app.use('/vendor/three', express.static(three));
  else app.get('/vendor/three/:file', (req, res) => res.redirect(`${THREE_CDN}/${encodeURIComponent(req.params.file)}`));
  app.use('/shared', express.static(path.join(root, 'shared')));
  app.use(express.static(path.join(root, 'client')));
  app.get('/health', (req, res) => res.json({ ok: true, rooms: rooms.rooms.size }));

  // Set ALLOWED_ORIGINS when the client is hosted on a different domain from this server.
  const allowed = origins ? origins.split(',') : null;
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048,
    verifyClient: ({ origin, req }) => !origin || origin === 'https://goli5.local' || (allowed ? allowed.includes(origin) : new URL(origin).host === req.headers.host) });

  wss.on('connection', ws => {
    const client = { ws, id: null, profile: null, room: null, member: null };
    let budget = 120, at = Date.now();
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    ws.on('close', () => rooms.disconnect(client));
    ws.on('message', raw => {
      const now = Date.now(); budget = Math.min(120, budget + (now - at) * 0.09); at = now; // 90 messages a second
      if (--budget < 0) return ws.close(1008, 'Rate limit');
      try {
        const msg = JSON.parse(raw);
        if (msg.type === 'hello') {
          if (client.id) return;
          client.profile = cleanProfile(msg.profile);
          const s = store.login(msg.id, msg.token, client.profile.name);
          client.id = s.id;
          ws.send(JSON.stringify({ type: 'welcome', ...s }));
          if (!rooms.resume(client)) ws.send(JSON.stringify({ type: 'gone' }));
        } else if (!client.id) return;
        else if (msg.type === 'leaderboard') ws.send(JSON.stringify({ type: 'leaderboard', period: msg.period, rows: store.leaderboard(msg.period) }));
        else rooms.handle(client, msg);
      } catch { ws.send(JSON.stringify({ type: 'error', message: 'Bad message.' })); }
    });
  });
  const ping = setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 10000);

  return {
    server, store, rooms,
    listen: port => new Promise(res => server.listen(port, () => res(server.address().port))),
    close() { clearInterval(ping); rooms.stop(); store.flush(); wss.clients.forEach(ws => ws.terminate()); wss.close(); server.close(); },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = createServer();
  app.listen(Number(process.env.PORT) || 3000).then(p => console.log(`GOLI 5 running at http://localhost:${p}`));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { app.close(); process.exit(0); });
}
