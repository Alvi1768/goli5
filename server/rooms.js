import crypto from 'node:crypto';
import { createMatch, step, snapshot, switchTarget, followPass, DT, DIFFICULTY } from '../shared/sim.js';
import { MAPS, DEFAULT_KITS, BOT_NAMES, awayKit } from '../shared/kits.js';

const ROLE_ORDER = [4, 3, 1, 2, 0]; // the keeper is the last slot a human gets
const DURATIONS = [180, 240, 300];

export function createRooms(store, { quickWait = 15, holdSeconds = 60 } = {}) {
  const rooms = new Map();
  const send = (mem, msg) => { if (mem.client?.ws.readyState === 1 && mem.client.ws.bufferedAmount < 256 * 1024) mem.client.ws.send(JSON.stringify(msg)); };
  const broadcast = (room, msg) => room.members.forEach(m => send(m, msg));
  const teamSize = (room, t) => room.members.filter(m => m.team === t).length;

  function cleanSettings(s = {}, base = { map: 'goli', duration: 180, difficulty: 'normal' }) {
    s = s && typeof s === 'object' ? s : {};
    return {
      map: Object.hasOwn(MAPS, s.map) ? s.map : base.map,
      duration: DURATIONS.includes(s.duration) ? s.duration : base.duration,
      difficulty: Object.hasOwn(DIFFICULTY, s.difficulty) ? s.difficulty : base.difficulty,
    };
  }

  function publicState(room) {
    return {
      type: 'room', code: room.code, quick: room.quick, host: room.host, settings: room.settings,
      countdown: room.quick ? Math.max(0, Math.ceil((room.startAt - Date.now()) / 1000)) : null,
      members: room.members.map(m => ({ id: m.id, name: m.profile.name, team: m.team, online: !!m.client })),
    };
  }
  const sync = room => room.members.forEach(m => send(m, { ...publicState(room), you: m.id }));

  function newRoom(quick, settings) {
    let code;
    do code = Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join(''); while (rooms.has(code));
    const room = { code, quick, settings: cleanSettings(settings), members: [], host: null, match: null, startAt: Date.now() + quickWait * 1000, ticks: 0, events: [] };
    rooms.set(code, room); return room;
  }

  function join(room, client) {
    const team = teamSize(room, 0) <= teamSize(room, 1) ? 0 : 1;
    const mem = { id: client.id, profile: client.profile, team, client, slot: -1, input: null, inputAt: 0, actions: [], goals: 0, assists: 0, gone: 0 };
    room.members.push(mem); room.host ||= mem.id; client.room = room; client.member = mem;
    if (room.match) seat(room, mem);
    return mem;
  }

  function seat(room, mem) { // give a member a free player on their team
    const used = new Set(room.members.filter(m => m !== mem).map(m => m.slot));
    mem.slot = ROLE_ORDER.map(r => mem.team * 5 + r).find(i => !used.has(i));
    mem.home = mem.slot;
  }

  function meta(room) {
    const kits = [0, 1].map(t => room.members.find(m => m.team === t)?.profile.kit || DEFAULT_KITS[t]);
    kits[1] = awayKit(kits[0], kits[1]);
    const players = Array.from({ length: 10 }, (_, i) => ({ name: BOT_NAMES[i], number: (i % 5) + 1, accessory: 'none', bot: true }));
    for (const m of room.members) players[m.home] = { name: m.profile.name, number: m.profile.number, accessory: m.profile.accessory, bot: false };
    return { type: 'start', code: room.code, settings: room.settings, kits, players };
  }

  function start(room) {
    if (room.match) return;
    room.match = createMatch({ ...room.settings, seed: crypto.randomInt(1, 2 ** 31) });
    room.members.forEach(m => { m.slot = -1; });
    room.members.forEach(m => seat(room, m));
    const msg = meta(room);
    room.members.forEach(m => send(m, { ...msg, you: m.slot }));
  }

  function remove(room, mem) {
    if (room.match && room.match.phase !== 'ended') { // walking out of a live match counts as a loss
      const t = mem.team, humans = teamSize(room, 1 - t) > 0;
      store.record(mem.id, { result: 'loss', score: `${room.match.score[t]}-${room.match.score[1 - t]}`, goals: mem.goals, assists: mem.assists, cleanSheet: false, oppRating: 1000, humanOpponents: humans });
    }
    room.members.splice(room.members.indexOf(mem), 1);
    if (mem.client) { mem.client.room = mem.client.member = null; }
    if (room.host === mem.id) room.host = room.members[0]?.id || null;
    if (!room.members.length) rooms.delete(room.code); else if (!room.match) sync(room);
  }

  function finish(room) {
    const m = room.match, avg = t => { const l = room.members.filter(x => x.team === t); return l.length ? l.reduce((a, x) => a + store.rating(x.id), 0) / l.length : 1000; };
    const ratings = [avg(0), avg(1)], sizes = [teamSize(room, 0), teamSize(room, 1)];
    for (const mem of room.members) {
      const t = mem.team, mine = m.score[t], theirs = m.score[1 - t];
      const delta = store.record(mem.id, {
        result: mine > theirs ? 'win' : mine < theirs ? 'loss' : 'draw', score: `${mine}-${theirs}`,
        goals: mem.goals, assists: mem.assists, cleanSheet: theirs === 0, oppRating: ratings[1 - t], humanOpponents: sizes[1 - t] > 0,
      });
      send(mem, { type: 'result', score: m.score, stats: m.stats, team: t, goals: mem.goals, assists: mem.assists, delta, profile: store.profile(mem.id) });
    }
    room.members.forEach(mem => { if (mem.client) mem.client.room = mem.client.member = null; });
    rooms.delete(room.code);
  }

  function tick(room) {
    const m = room.match, now = Date.now(), inputs = {};
    for (const mem of room.members) {
      if (!mem.client) continue; // AI covers a disconnected player
      const fresh = now - mem.inputAt < 1000 && mem.input;
      inputs[mem.slot] = { ...(fresh ? mem.input : {}), actions: mem.actions.splice(0) };
    }
    step(m, inputs, DT);
    for (const e of m.events) if (e.t === 'goal') for (const mem of room.members) {
      if (!e.own && mem.slot === e.scorer) mem.goals++;
      if (mem.slot === e.assist) mem.assists++;
    }
    room.events.push(...m.events.splice(0));
    for (const mem of room.members) if (mem.client) mem.slot = followPass(m, mem.slot);
    if (++room.ticks % 3 === 0 || m.phase === 'ended') {
      const s = snapshot(m), ev = room.events.splice(0);
      room.members.forEach(mem => send(mem, { type: 'snap', s, ev, you: mem.slot, tags: room.members.map(x => [x.home, x.slot]) }));
    }
    if (m.phase === 'ended') finish(room);
  }

  // Fixed 60 Hz simulation that catches up if timers run late.
  let last = performance.now(), acc = 0, slow = 0;
  const timer = setInterval(() => {
    const now = performance.now(); acc = Math.min(acc + (now - last) / 1000, 0.25); last = now;
    while (acc >= DT) { acc -= DT; for (const room of rooms.values()) if (room.match) tick(room); }
    if (++slow < 30) return;
    slow = 0;
    for (const room of [...rooms.values()]) {
      for (const mem of [...room.members]) if (!mem.client && Date.now() - mem.gone > holdSeconds * 1000) remove(room, mem);
      if (!rooms.has(room.code) || room.match) continue;
      if (room.quick) { if (Date.now() >= room.startAt || room.members.length >= 10) start(room); else sync(room); }
    }
  }, 1000 / 60);

  const leave = client => { if (client.room) remove(client.room, client.member); };

  return {
    rooms,
    stop: () => clearInterval(timer),
    resume(client) { // after a reconnect, take the held seat back
      for (const room of rooms.values()) {
        const mem = room.members.find(m => m.id === client.id);
        if (!mem) continue;
        if (mem.client) { mem.client.room = mem.client.member = null; mem.client.ws.close(4000, 'Signed in elsewhere'); }
        mem.client = client; client.room = room; client.member = mem;
        if (room.match) send(mem, { ...meta(room), you: mem.slot, resumed: true }); else sync(room);
        return true;
      }
      return false;
    },
    disconnect(client) {
      const mem = client.member; if (!mem || mem.client !== client) return;
      mem.client = null; mem.gone = Date.now(); mem.actions.length = 0;
      if (!client.room.match) sync(client.room);
    },
    handle(client, msg) {
      const room = client.room, mem = client.member;
      if (msg.type === 'input') {
        if (!room?.match) return;
        const num = v => (Number.isFinite(v) ? Math.max(-10, Math.min(10, v)) : 0);
        mem.input = { mx: num(msg.mx), mz: num(msg.mz), aim: num(msg.aim), sprint: !!msg.sprint }; mem.inputAt = Date.now();
        for (const a of Array.isArray(msg.actions) ? msg.actions.slice(0, 3) : []) {
          if (a?.t === 'switch') { if (room.match.owner !== mem.slot) mem.slot = switchTarget(room.match, mem.slot); }
          else if (['shoot', 'pass', 'through', 'tackle'].includes(a?.t) && mem.actions.length < 3) mem.actions.push({ t: a.t, power: num(a.power) });
        }
        return;
      }
      if (msg.type === 'leave') return leave(client);
      if (msg.type === 'quick' || msg.type === 'create' || msg.type === 'join') {
        leave(client);
        let target;
        if (msg.type === 'quick') target = [...rooms.values()].find(r => r.quick && !r.match && r.members.length < 10) || newRoom(true);
        else if (msg.type === 'create') target = newRoom(false, msg.settings);
        else {
          target = rooms.get(String(msg.code).toUpperCase().trim());
          if (!target) return send({ client }, { type: 'error', message: 'No room with that code.' });
          if (target.members.length >= 10) return send({ client }, { type: 'error', message: 'That room is full.' });
        }
        const joined = join(target, client);
        if (target.match) send(joined, { ...meta(target), you: joined.slot }); else sync(target);
        return;
      }
      if (!room || room.match) return;
      if (msg.type === 'team' && (msg.team === 0 || msg.team === 1) && msg.team !== mem.team && teamSize(room, msg.team) < 5 && !room.quick) { mem.team = msg.team; sync(room); }
      if (msg.type === 'settings' && room.host === client.id && !room.quick) { room.settings = cleanSettings(msg.settings, room.settings); sync(room); }
      if (msg.type === 'start' && room.host === client.id && !room.quick) start(room);
    },
  };
}
