import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goli-'));
const app = createServer({ dataDir, quickWait: 1 });
const port = await app.listen(0);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function connect(name, auth = {}) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const c = { ws, log: [], send: m => ws.send(JSON.stringify(m)),
    async next(type, pred = () => true) {
      for (let i = 0; i < 500; i++) { const at = c.log.findIndex(m => m.type === type && pred(m)); if (at >= 0) return c.log.splice(0, at + 1).pop(); await sleep(10); }
      throw new Error('timeout waiting for ' + type);
    } };
  ws.on('message', d => c.log.push(JSON.parse(d)));
  return new Promise(res => ws.on('open', async () => { c.send({ type: 'hello', profile: { name }, ...auth }); c.auth = await c.next('welcome'); res(c); }));
}
const ok = n => console.log('ok -', n);

const a = await connect('Asha'), b = await connect('<b>Babu</b>');
a.send({ type: 'create', settings: { map: 'village', duration: 9, difficulty: 'hard' } });
const room = await a.next('room');
assert.match(room.code, /^[A-Z2-9]{5}$/); assert.deepEqual(room.settings, { map: 'village', duration: 180, difficulty: 'hard' });
b.send({ type: 'join', code: 'ZZZZZ' }); await b.next('error');
b.send({ type: 'join', code: room.code.toLowerCase() });
const joined = await b.next('room');
assert.deepEqual(joined.members.map(m => m.team), [0, 1]); assert.equal(joined.members[1].name, 'bBabub'); ok('room codes, validation, team balancing');

b.send({ type: 'start' }); b.send({ type: 'settings', settings: { map: 'club' } }); await sleep(100);
assert.equal(app.rooms.rooms.get(room.code).match, null); assert.equal(app.rooms.rooms.get(room.code).settings.map, 'village'); ok('only the host starts or configures');

a.send({ type: 'start' });
const sa = await a.next('start'), sb = await b.next('start');
assert.equal(sa.you, 4); assert.equal(sb.you, 9); assert.equal(sa.players.filter(p => p.bot).length, 8); ok('AI fills the other eight places');

const s1 = await a.next('snap'), s2 = await b.next('snap', m => m.s.time === s1.s.time && m.s.ball[0] === s1.s.ball[0]);
assert.deepEqual(s1.s.p, s2.s.p); ok('both clients receive the same server state');

await sleep(1500);
const match = app.rooms.rooms.get(room.code).match, x0 = match.players[9].z;
for (let i = 0; i < 20; i++) { b.send({ type: 'input', mx: 0, mz: 1, aim: 0 }); await sleep(30); }
assert(Math.abs(match.players[app.rooms.rooms.get(room.code).members[1].slot].z - x0) > 0.5); ok('client input moves their player on the server');

b.ws.close(); await sleep(150);
const b2 = await connect('Babu', { id: b.auth.id, token: b.auth.token });
assert.equal(b2.auth.id, b.auth.id); assert.equal((await b2.next('start')).resumed, true); ok('reconnect takes the seat back');
const thief = await connect('Thief', { id: b.auth.id, token: 'wrong' });
assert.notEqual(thief.auth.id, b.auth.id); ok('player id cannot be taken without its token');

match.phase = 'play'; match.taker = -1; match.time = 0.05; match.score = [2, 0]; match.owner = -1;
const res = await a.next('result');
assert(res.delta > 0); assert.equal(res.profile.stats.wins, 1); assert.equal(app.store.profile(b.auth.id).stats.losses, 1);
a.send({ type: 'leaderboard', period: 'week' });
assert.equal((await a.next('leaderboard')).rows[0].name, 'Asha'); ok('server records the result and ranks it');

const q1 = await connect('Q1'), q2 = await connect('Q2');
q1.send({ type: 'quick' }); q2.send({ type: 'quick' });
const [m1, m2] = [await q1.next('start'), await q2.next('start')];
assert.equal(m1.code, m2.code); ok('quick match pairs players and starts');

const spam = await connect('Spam'); const closed = new Promise(r => spam.ws.on('close', r));
for (let i = 0; i < 400; i++) spam.send({ type: 'leaderboard' });
assert.equal(await closed, 1008); ok('rate limit disconnects a flooder');

app.close(); fs.rmSync(dataDir, { recursive: true, force: true });
