// GOLI 5 match engine. Pure JS: the server runs it for online play, the browser for offline play.
// Units are metres and seconds. x runs goal to goal, z across, y up.
export const FIELD = { hl: 20, hw: 13, goalHW: 3, goalH: 2.4, goalDepth: 1.6, ballR: 0.22, playerR: 0.45, boxX: 6, boxHW: 6 };
export const DIFFICULTY = {
  easy:   { speed: 0.86, think: 0.6,  noise: 0.16, react: 0.30, reach: 1.0 },
  normal: { speed: 0.95, think: 0.35, noise: 0.09, react: 0.20, reach: 1.2 },
  hard:   { speed: 1.02, think: 0.18, noise: 0.04, react: 0.10, reach: 1.4 },
};
export const DT = 1 / 60;
const G = 16, FORMATION = [[-19, 0], [-12, -6], [-12, 6], [-4, -5], [-2.5, 2]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hyp = Math.hypot;
export const attackDir = team => (team === 0 ? 1 : -1);

export function createMatch({ duration = 180, difficulty = 'normal', goldenGoal = false, seed = 1 } = {}) {
  const m = {
    duration, difficulty: DIFFICULTY[difficulty] ? difficulty : 'normal', goldenGoal, seed: seed >>> 0 || 1,
    time: duration, score: [0, 0], phase: 'kickoff', phaseT: 1.2, owner: -1, lastTouch: -1, prevTouch: -1,
    ball: { x: 0, y: FIELD.ballR, z: 0, vx: 0, vy: 0, vz: 0 }, players: [], events: [], taker: -1, kickoffTeam: 0,
    stats: [0, 1].map(() => ({ shots: 0, onTarget: 0, passes: 0, completed: 0, tackles: 0, saves: 0, possession: 0 })),
    passFrom: -1, receiver: -1, golden: false, calls: [null, null],
  };
  for (let i = 0; i < 10; i++) {
    m.players.push({ i, team: i < 5 ? 0 : 1, role: i % 5, x: 0, z: 0, vx: 0, vz: 0, dir: 0, stamina: 1, noPick: 0,
      tackleT: 0, tackleCd: 0, stunT: 0, diveT: 0, diveZ: 0, kickT: 0, think: 0, hold: 0, human: false,
      goals: 0, assists: 0, saves: 0, shield: 0 });
  }
  kickoff(m, 0);
  return m;
}

function rnd(m) { // deterministic xorshift
  let s = m.seed; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; m.seed = s >>> 0; return m.seed / 4294967296;
}

function kickoff(m, team) {
  for (const p of m.players) {
    const d = attackDir(p.team);
    p.x = FORMATION[p.role][0] * d; p.z = FORMATION[p.role][1] * d;
    p.vx = p.vz = p.stunT = p.tackleT = p.diveT = p.noPick = p.hold = 0;
    p.dir = d > 0 ? 0 : Math.PI;
  }
  const taker = m.players[team * 5 + 4];
  taker.x = -0.6 * attackDir(team); taker.z = 0;
  Object.assign(m.ball, { x: 0, y: FIELD.ballR, z: 0, vx: 0, vy: 0, vz: 0 });
  m.owner = m.taker = taker.i; m.lastTouch = m.prevTouch = m.passFrom = -1;
  m.kickoffTeam = team; m.phase = 'kickoff'; m.phaseT = 1.2;
  m.events.push({ t: 'whistle' });
}

function restart(m, team, x, z, label) {
  const b = m.ball;
  Object.assign(b, { x, y: FIELD.ballR, z, vx: 0, vy: 0, vz: 0 });
  const isGoalKick = label === 'Goal kick';
  let best = m.players[team * 5];
  if (!isGoalKick) {
    let bd = 1e9;
    for (const p of m.players) if (p.team === team && p.role) { const d = hyp(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  }
  const inX = -Math.sign(x), inZ = -Math.sign(z), a = Math.atan2(inZ * 0.6, inX * 0.6 || 0.01);
  best.x = x - Math.cos(a) * 0.6; best.z = z - Math.sin(a) * 0.6; best.dir = a; best.vx = best.vz = 0; best.stunT = 0; best.hold = 0;
  for (const p of m.players) if (p.team !== team) {
    const d = hyp(p.x - x, p.z - z);
    if (d < 4) { const k = d > 0.01 ? 4 / d : 0; p.x = clamp(x + (k ? (p.x - x) * k : inX * 4), -FIELD.hl, FIELD.hl); p.z = clamp(z + (p.z - z) * k, -FIELD.hw, FIELD.hw); }
  }
  m.owner = m.taker = best.i; m.passFrom = -1; m.phase = 'restart'; m.phaseT = 0.8;
  m.events.push({ t: 'notice', text: label }, { t: 'whistle' });
}

function touch(m, i) {
  if (i !== m.passFrom) m.receiver = -1;
  if (m.lastTouch !== i) { m.prevTouch = m.lastTouch; m.lastTouch = i; }
  if (m.passFrom >= 0 && i !== m.passFrom) {
    if (m.players[i].team === m.players[m.passFrom].team) m.stats[m.players[i].team].completed++;
    m.passFrom = -1;
  }
}

function release(m, p, vx, vy, vz) {
  const b = m.ball;
  Object.assign(b, { vx, vy, vz }); m.owner = -1; p.noPick = 0.35; p.kickT = 0.3; p.hold = 0; touch(m, p.i);
  if (m.phase !== 'play') { m.phase = 'play'; m.taker = -1; }
  m.events.push({ t: 'kick', power: clamp(hyp(vx, vy, vz) / 28, 0, 1) });
}

export function shoot(m, p, power, aim) {
  if (m.owner !== p.i) return false;
  power = clamp(power, 0, 1);
  const d = attackDir(p.team), gx = FIELD.hl * d;
  let a = aim;
  if (p.x * d > -4 && Math.cos(aim) * d > -0.5) a = Math.atan2(Math.sin(aim) * (FIELD.goalHW - 0.4) - p.z, gx - p.x);
  a += (rnd(m) - 0.5) * 0.1 * power;
  const speed = 12 + 17 * power, b = m.ball;
  const vx = Math.cos(a) * speed, vz = Math.sin(a) * speed;
  m.stats[p.team].shots++;
  const t = vx * d > 0.1 ? (gx - b.x) / vx : -1;
  if (t > 0 && Math.abs(b.z + vz * t) < FIELD.goalHW) m.stats[p.team].onTarget++;
  release(m, p, vx, 1 + 5 * power * power, vz);
  return true;
}

export function pass(m, p, aim, through = false, target = null) {
  if (m.owner !== p.i) return false;
  let best = target, bs = -1e9;
  if (!target) for (const q of m.players) {
    if (q.team !== p.team || q === p) continue;
    const dx = q.x - p.x, dz = q.z - p.z, dist = hyp(dx, dz) || 1;
    const align = (dx * Math.cos(aim) + dz * Math.sin(aim)) / dist;
    const s = align * 3 - dist * 0.05 + (through ? dx * attackDir(p.team) * 0.08 : 0) - (q.role === 0 ? 1.5 : 0);
    if (s > bs) { bs = s; best = q; }
  }
  const lead = through ? 5 : 0, dist0 = hyp(best.x - p.x, best.z - p.z), eta = dist0 / 15;
  const tx = clamp(best.x + best.vx * eta + lead * attackDir(p.team), -FIELD.hl + 1, FIELD.hl - 1);
  const tz = clamp(best.z + best.vz * eta, -FIELD.hw + 0.5, FIELD.hw - 0.5);
  const dx = tx - m.ball.x, dz = tz - m.ball.z, dist = hyp(dx, dz) || 1;
  const speed = clamp(dist * 0.85 + 7, 9, 22);
  m.stats[p.team].passes++;
  release(m, p, dx / dist * speed, dist > 14 ? 3.5 : 0.6, dz / dist * speed);
  m.passFrom = p.i; m.receiver = best.i;
  return true;
}

// A teammate without the ball asks for it. AI holders obey; humans see the marker.
export function callForBall(m, p) {
  if (m.owner < 0 || m.owner === p.i || m.players[m.owner].team !== p.team) return false;
  m.calls[p.team] = { by: p.i, t: 1.5 };
  return true;
}

export function tackle(m, p) {
  if (p.tackleCd > 0 || p.stunT > 0 || m.phase !== 'play' || m.owner === p.i) return false;
  p.tackleCd = 1.1; p.tackleT = 0.3;
  if (p.role === 0) { p.diveT = 0.45; p.diveZ = Math.sign(m.ball.z - p.z) || 1; }
  return true;
}

// Nearest same-team outfield player to the ball that no human is controlling.
export function switchTarget(m, current) {
  const me = m.players[current]; let best = current, bd = 1e9;
  for (const p of m.players) {
    if (p.team !== me.team || p.i === current || p.human || p.role === 0) continue;
    const d = hyp(p.x - m.ball.x, p.z - m.ball.z); if (d < bd) { bd = d; best = p.i; }
  }
  return best;
}

export function applyInput(m, i, input, dt = DT) {
  const p = m.players[i];
  let mx = input.mx || 0, mz = input.mz || 0; const len = hyp(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  move(m, p, mx, mz, !!input.sprint, dt, 1);
  const aim = Number.isFinite(input.aim) ? input.aim : p.dir;
  for (const a of input.actions || []) {
    if (a.t === 'shoot') shoot(m, p, a.power, aim);
    else if (a.t === 'pass') pass(m, p, aim);
    else if (a.t === 'through') pass(m, p, aim, true);
    else if (a.t === 'tackle') tackle(m, p);
    else if (a.t === 'call') callForBall(m, p);
  }
}

function move(m, p, mx, mz, sprint, dt, mult) {
  const locked = m.phase === 'ended' || m.phase === 'goal' || (m.phase !== 'play' && p.i === m.taker);
  if (locked || p.stunT > 0) { mx = mz = 0; }
  const moving = hyp(mx, mz) > 0.1;
  sprint = sprint && moving && p.stamina > 0.05;
  p.stamina = clamp(p.stamina + (sprint ? -0.22 : 0.12) * dt, 0, 1);
  let max = (sprint ? 8.4 : 6) * mult * (m.owner === p.i ? 0.9 : 1);
  if (p.tackleT > 0) { max = 11; mx = Math.cos(p.dir); mz = Math.sin(p.dir); }
  if (p.diveT > 0) { max = 9; mx = 0; mz = p.diveZ; }
  const k = Math.min(1, 12 * dt);
  p.vx += (mx * max - p.vx) * k; p.vz += (mz * max - p.vz) * k;
  p.x = clamp(p.x + p.vx * dt, -FIELD.hl - 0.3, FIELD.hl + 0.3);
  p.z = clamp(p.z + p.vz * dt, -FIELD.hw - 0.3, FIELD.hw + 0.3);
  if (moving && p.tackleT <= 0 && p.diveT <= 0 && !locked) p.dir = Math.atan2(mz, mx);
}

// ---------- AI ----------
function laneClear(m, p, x, z) {
  let min = 9;
  const dx = x - p.x, dz = z - p.z, l2 = dx * dx + dz * dz || 1;
  for (const q of m.players) if (q.team !== p.team) {
    const t = clamp(((q.x - p.x) * dx + (q.z - p.z) * dz) / l2, 0.05, 1);
    min = Math.min(min, hyp(q.x - p.x - dx * t, q.z - p.z - dz * t));
  }
  return min;
}

function chasers(m) {
  return [0, 1].map(team => {
    const fx = m.ball.x + m.ball.vx * 0.35, fz = m.ball.z + m.ball.vz * 0.35;
    return m.players.filter(p => p.team === team && p.role && !p.human)
      .sort((a, b) => hyp(a.x - fx, a.z - fz) - hyp(b.x - fx, b.z - fz)).map(p => p.i);
  });
}

function goTo(m, p, x, z, sprint, dt, mult) {
  const dx = x - p.x, dz = z - p.z, d = hyp(dx, dz);
  const s = d < 0.25 ? 0 : Math.min(1, d / 1.2) / d;
  move(m, p, dx * s, dz * s, sprint, dt, mult);
}

function keeper(m, p, dt, cfg) {
  const d = attackDir(p.team), own = -FIELD.hl * d, b = m.ball;
  if (m.owner === p.i) {
    p.hold += dt; move(m, p, 0, 0, false, dt, 1); p.dir = d > 0 ? 0 : Math.PI;
    const call = m.calls[p.team];
    if (call && (m.phase === 'play' || m.phaseT <= 0)) { m.calls[p.team] = null; return void pass(m, p, p.dir, false, m.players[call.by]); }
    if (p.hold > 0.9 && (m.phase === 'play' || m.phaseT <= 0)) pass(m, p, p.dir + (rnd(m) - 0.5));
    return;
  }
  const toward = -b.vx * d;
  if (m.owner < 0 && toward > 6) {
    const t = (own + d * 0.8 - b.x) / b.vx;
    if (t > 0 && t < 1.1) {
      const z = b.z + b.vz * t;
      p.think += dt;
      if (p.think > cfg.react && Math.abs(z) < FIELD.goalHW + 0.6) {
        if (p.diveT <= 0 && Math.abs(z - p.z) > 0.7 && t < 0.5) { p.diveT = 0.4; p.diveZ = Math.sign(z - p.z); }
        goTo(m, p, own + d * 0.8, z, true, dt, cfg.speed);
        return;
      }
    }
  } else p.think = 0;
  const loose = m.owner < 0 && Math.abs(b.x - own) < FIELD.boxX && Math.abs(b.z) < FIELD.boxHW && hyp(b.vx, b.vz) < 8;
  if (loose) goTo(m, p, b.x, b.z, true, dt, cfg.speed);
  else goTo(m, p, own + d * clamp((Math.abs(b.x - own)) * 0.12, 0.7, 2.6), clamp(b.z * 0.35, -2.4, 2.4), false, dt, cfg.speed);
}

function think(m, p, dt, order) {
  const cfg = DIFFICULTY[m.difficulty], d = attackDir(p.team), b = m.ball, gx = FIELD.hl * d;
  if (p.role === 0) return keeper(m, p, dt, cfg);
  p.think -= dt;
  if (m.owner === p.i) {
    p.hold += dt;
    const call = m.calls[p.team];
    if (call && call.by !== p.i && (m.phase === 'play' || m.phaseT <= 0)) { m.calls[p.team] = null; return void pass(m, p, p.dir, false, m.players[call.by]); }
    let near = 9;
    for (const q of m.players) if (q.team !== p.team) near = Math.min(near, hyp(q.x - p.x, q.z - p.z));
    const goalDist = hyp(gx - p.x, p.z);
    if (p.think <= 0 && (m.phase === 'play' || m.phaseT <= 0)) {
      p.think = cfg.think;
      const tz = (rnd(m) < 0.5 ? -1 : 1) * (FIELD.goalHW - 0.8);
      if (m.phase !== 'play') return void pass(m, p, d > 0 ? 0 : Math.PI);
      if (goalDist < 13 && laneClear(m, p, gx, tz) > 0.8)
        return void shoot(m, p, clamp(goalDist / 18 + 0.15, 0.3, 0.85), Math.atan2(tz - p.z, gx - p.x) + (rnd(m) - 0.5) * cfg.noise * 3);
      let best = null, bs = near < 2.5 || p.hold > 2.5 ? -1 : 4;
      for (const q of m.players) {
        if (q.team !== p.team || q === p || q.role === 0) continue;
        const dist = hyp(q.x - p.x, q.z - p.z), lane = laneClear(m, p, q.x, q.z);
        if (lane < 1.5 || dist < 3 || dist > 20) continue;
        const s = (q.x - p.x) * d * 0.4 + lane - dist * 0.05;
        if (s > bs) { bs = s; best = q; }
      }
      if (best) return void pass(m, p, Math.atan2(best.z - p.z, best.x - p.x) + (rnd(m) - 0.5) * cfg.noise * 2);
    }
    // dribble toward goal, bending away from the nearest defender ahead
    let dx = gx - p.x, dz = -p.z * 0.6; const l = hyp(dx, dz) || 1; dx /= l; dz /= l;
    for (const q of m.players) if (q.team !== p.team) {
      const ox = p.x - q.x, oz = p.z - q.z, dist = hyp(ox, oz);
      if (dist < 3.5 && dist > 0.1) { dz += oz / dist * (3.5 - dist) * 0.5; dx += ox / dist * (3.5 - dist) * 0.2; }
    }
    if (Math.abs(p.z) > FIELD.hw - 1.5) dz = -Math.sign(p.z);
    const n = hyp(dx, dz) || 1;
    return move(m, p, dx / n, dz / n, near > 4, dt, cfg.speed);
  }
  p.hold = 0;
  const ours = m.owner >= 0 && m.players[m.owner].team === p.team;
  const rank = order[p.team].indexOf(p.i);
  if (p.i === m.receiver && m.owner < 0) // meet the pass
    return goTo(m, p, b.x + b.vx * 0.15, b.z + b.vz * 0.15, true, dt, cfg.speed);
  if (!ours && rank === 0) {
    const lead = m.owner < 0 ? 0.3 : 0.15;
    goTo(m, p, b.x + b.vx * lead, b.z + b.vz * lead, true, dt, cfg.speed);
    if (m.owner >= 0 && m.players[m.owner].shield <= 0 && hyp(b.x - p.x, b.z - p.z) < 1.4 && p.think <= 0) { p.think = 0.4 + cfg.think * 2; if (rnd(m) < 0.5) tackle(m, p); }
    return;
  }
  if (!ours && rank === 1) { // cover: get goal-side of the ball
    return goTo(m, p, b.x - d * 3.5, b.z * 0.7, false, dt, cfg.speed);
  }
  let x = FORMATION[p.role][0] * d + b.x * 0.65 + (ours ? d * 6 : -d * 1.5);
  let z = FORMATION[p.role][1] * d * (ours ? 1.4 : 0.8) + b.z * 0.25;
  if (!ours) { // mark the closest opponent to this zone, goal-side
    let mark = null, md = 6;
    for (const q of m.players) if (q.team !== p.team && q.role) { const dist = hyp(q.x - x, q.z - z); if (dist < md) { md = dist; mark = q; } }
    if (mark) { x = mark.x - d * 1.2; z = mark.z; }
  }
  goTo(m, p, clamp(x, -FIELD.hl + 3, FIELD.hl - 3), clamp(z, -FIELD.hw + 1, FIELD.hw - 1), false, dt, cfg.speed);
}

// ---------- ball ----------
function deflect(b, x, y, z, r, rest) { // bounce the ball off a point obstacle
  const dx = b.x - x, dy = b.y - y, dz = b.z - z, d = hyp(dx, dy, dz), min = r + FIELD.ballR;
  if (d >= min || d < 1e-6) return false;
  const nx = dx / d, ny = dy / d, nz = dz / d, vn = b.vx * nx + b.vy * ny + b.vz * nz;
  b.x = x + nx * min; b.y = y + ny * min; b.z = z + nz * min;
  if (vn < 0) { b.vx -= (1 + rest) * vn * nx; b.vy -= (1 + rest) * vn * ny; b.vz -= (1 + rest) * vn * nz; }
  return true;
}

function stepBall(m, dt) {
  const b = m.ball, R = FIELD.ballR;
  const o = m.owner >= 0 ? m.players[m.owner] : null;
  if (o) { // dribbling: a spring pulls the ball to a point ahead of the feet
    const tx = o.x + Math.cos(o.dir) * 0.75, tz = o.z + Math.sin(o.dir) * 0.75, k = Math.min(1, 18 * dt);
    b.vx += (o.vx + (tx - b.x) * 10 - b.vx) * k; b.vz += (o.vz + (tz - b.z) * 10 - b.vz) * k;
  }
  b.vy -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.y < R) {
    b.y = R;
    if (b.vy < -2) { m.events.push({ t: 'bounce', power: clamp(-b.vy / 10, 0, 1) }); b.vy = -b.vy * 0.6; } else b.vy = 0;
    const f = Math.pow(0.55, dt); b.vx *= f; b.vz *= f;
  } else { const f = Math.pow(0.9, dt); b.vx *= f; b.vz *= f; }
  for (const sx of [-1, 1]) {
    const gx = FIELD.hl * sx;
    for (const sz of [-1, 1]) if (b.y < FIELD.goalH) deflect(b, gx, b.y, FIELD.goalHW * sz, 0.09, 0.7);
    if (Math.abs(b.z) < FIELD.goalHW) deflect(b, gx, FIELD.goalH, b.z, 0.09, 0.7);
  }
}

function inNet(m) {
  const b = m.ball, back = FIELD.hl + FIELD.goalDepth - FIELD.ballR, side = Math.sign(b.x);
  if (Math.abs(b.x) > back) { b.x = back * side; b.vx *= -0.15; }
  if (Math.abs(b.z) > FIELD.goalHW - FIELD.ballR) { b.z = (FIELD.goalHW - FIELD.ballR) * Math.sign(b.z); b.vz *= -0.15; }
}

function contacts(m) {
  const b = m.ball, cfg = DIFFICULTY[m.difficulty];
  for (const p of m.players) {
    if (p.noPick > 0 || p.stunT > 0 || p.i === m.owner) continue;
    const dist = hyp(b.x - p.x, b.z - p.z), gk = p.role === 0;
    const inBox = gk && Math.abs(p.x + FIELD.hl * attackDir(p.team)) < FIELD.boxX;
    let reach = 0.8, high = 1.3;
    if (inBox) { reach = p.human ? 1.3 : cfg.reach; high = 2.2; if (p.diveT > 0) reach += 0.8; }
    if (p.tackleT > 0) reach = 1.35;
    if (dist > reach || b.y > high) continue;
    if (m.owner >= 0) {
      const o = m.players[m.owner];
      if (o.team === p.team || o.role === 0) continue; // a keeper's hands are safe
      if (p.tackleT <= 0 || o.shield > 0) continue; // only a tackle can take an owned ball
      p.tackleT = 0; // one attempt per lunge
      if (rnd(m) > 0.6) continue;
      o.stunT = 0.5; p.shield = 0.8; o.noPick = 0.6; m.owner = -1; m.stats[p.team].tackles++; touch(m, p.i);
      b.vx = Math.cos(p.dir) * 6; b.vz = Math.sin(p.dir) * 6; b.vy = 1.5; p.noPick = 0.15;
      m.events.push({ t: 'tackle' });
      continue;
    }
    const speed = hyp(b.vx - p.vx, b.vy, b.vz - p.vz);
    const shotAt = gk && inBox && speed > 9 && b.vx * attackDir(p.team) < 0;
    if (shotAt) { m.stats[p.team].saves++; p.saves++; m.events.push({ t: 'save' }, { t: 'notice', text: 'Great save!' }); }
    if (speed < (inBox ? 19 : p.i === m.receiver ? 24 : 14) || p.tackleT > 0 && speed < 18) {
      p.shield = 0.7;
      m.owner = p.i; touch(m, p.i); p.hold = 0; p.think = DIFFICULTY[m.difficulty].think; return;
    }
    touch(m, p.i); p.noPick = 0.25;
    if (inBox) { b.vx = Math.abs(b.vx) * 0.35 * attackDir(p.team); b.vz += (b.z >= p.z ? 5 : -5); b.vy = 3; }
    else deflect(b, p.x, clamp(b.y, 0.3, 1.2), p.z, FIELD.playerR, 0.35);
  }
}

function separate(m) {
  const ps = m.players, min = FIELD.playerR * 2;
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) {
    const a = ps[i], c = ps[j], dx = c.x - a.x, dz = c.z - a.z, d = hyp(dx, dz);
    if (d >= min || d < 1e-6) continue;
    const push = (min - d) / 2 / d;
    a.x -= dx * push; a.z -= dz * push; c.x += dx * push; c.z += dz * push;
  }
}

function checkBounds(m) {
  const b = m.ball, R = FIELD.ballR, side = Math.sign(b.x) || 1;
  if (Math.abs(b.x) > FIELD.hl + R && Math.abs(b.z) < FIELD.goalHW && b.y < FIELD.goalH) {
    const team = side > 0 ? 0 : 1;
    m.score[team]++;
    let scorer = m.lastTouch >= 0 ? m.players[m.lastTouch] : null, own = false, assist = null;
    if (scorer && scorer.team !== team) {
      const prev = m.players[m.prevTouch];
      // a keeper or defender getting a touch on a shot still leaves the goal with the shooter
      if (prev && prev.team === team && scorer.role === 0) scorer = prev; else own = true;
    } else if (scorer) {
      const a = m.players[m.prevTouch];
      if (a && a !== scorer && a.team === team) assist = a;
    }
    if (scorer && !own) scorer.goals++;
    if (assist) assist.assists++;
    m.owner = -1; m.phase = 'goal'; m.phaseT = 3.5; m.kickoffTeam = 1 - team;
    m.events.push({ t: 'goal', team, scorer: scorer ? scorer.i : -1, assist: assist ? assist.i : -1, own });
    return;
  }
  const last = m.lastTouch >= 0 ? m.players[m.lastTouch].team : 0;
  if (Math.abs(b.z) > FIELD.hw + R) {
    restart(m, 1 - last, clamp(b.x, -FIELD.hl + 0.5, FIELD.hl - 0.5), Math.sign(b.z) * FIELD.hw, 'Kick-in');
  } else if (Math.abs(b.x) > FIELD.hl + R) {
    const defending = side > 0 ? 1 : 0;
    if (last === defending) restart(m, 1 - defending, side * (FIELD.hl - 0.3), Math.sign(b.z || 1) * (FIELD.hw - 0.3), 'Corner');
    else restart(m, defending, side * (FIELD.hl - 2.5), 0, 'Goal kick');
  }
}

function finish(m) { m.phase = 'ended'; m.owner = -1; m.events.push({ t: 'end' }, { t: 'whistle', long: true }); }

// inputs: Map or object of playerIndex -> input for human-controlled players.
export function step(m, inputs = {}, dt = DT) {
  if (m.phase === 'ended') return m;
  const b = m.ball;
  for (const p of m.players) {
    for (const k of ['noPick', 'shield', 'tackleT', 'tackleCd', 'stunT', 'diveT', 'kickT']) if (p[k] > 0) p[k] -= dt;
    p.human = inputs[p.i] !== undefined;
  }
  if (m.phase === 'goal') {
    m.phaseT -= dt; stepBall(m, dt); inNet(m);
    for (const p of m.players) move(m, p, 0, 0, false, dt, 1);
    if (m.phaseT <= 0) { if (m.golden || m.time <= 0) finish(m); else kickoff(m, m.kickoffTeam); }
    return m;
  }
  if (m.phase !== 'play') m.phaseT -= dt;
  else {
    m.time = Math.max(0, m.time - dt);
    if (m.owner >= 0) m.stats[m.players[m.owner].team].possession += dt;
  }
  for (let t = 0; t < 2; t++) if (m.calls[t] && (m.calls[t].t -= dt) <= 0) m.calls[t] = null;
  const order = chasers(m);
  for (const p of m.players) {
    if (p.human) applyInput(m, p.i, inputs[p.i], dt); else think(m, p, dt, order);
    if (p.role === 0 && m.owner === p.i && p.human) p.hold += dt;
  }
  if (m.phase !== 'play') {
    const t = m.players[m.taker];
    if (t) {
      Object.assign(b, { vx: 0, vz: 0 });
      for (const p of m.players) if (p.team !== t.team) {
        const dx = p.x - b.x, dz = p.z - b.z, d = hyp(dx, dz);
        if (d < 3.5 && d > 0.01) { p.x = b.x + dx / d * 3.5; p.z = b.z + dz / d * 3.5; }
      }
      if (m.phaseT < -5) pass(m, t, t.dir); // idle human taker: play it for them
    }
    return m;
  }
  separate(m); stepBall(m, dt); contacts(m); checkBounds(m);
  if (m.phase === 'play' && m.time <= 0) {
    if (m.goldenGoal && m.score[0] === m.score[1]) { if (!m.golden) { m.golden = true; m.events.push({ t: 'notice', text: 'Golden goal!' }); } }
    else finish(m);
  }
  return m;
}

// ---------- network snapshots ----------
const r = v => Math.round(v * 100) / 100;
export function snapshot(m) {
  const b = m.ball;
  return {
    time: r(m.time), score: m.score, phase: m.phase, owner: m.owner, golden: m.golden, taker: m.taker, calls: m.calls.filter(Boolean).map(c => c.by),
    ball: [r(b.x), r(b.y), r(b.z)],
    p: m.players.map(p => [r(p.x), r(p.z), r(p.dir), r(hyp(p.vx, p.vz)), p.tackleT > 0 ? 1 : p.diveT > 0 ? 2 : p.kickT > 0 ? 3 : p.stunT > 0 ? 4 : 0, r(p.stamina), p.diveZ]),
  };
}

// Control follows your own pass to the receiver, unless a human or the keeper is already there.
export function followPass(m, slot, taken = []) {
  const r = m.receiver;
  if (m.passFrom !== slot || r < 0) return slot;
  const q = m.players[r];
  return !q.human && !taken.includes(r) && q.role !== 0 && q.team === m.players[slot].team ? r : slot;
}

// Automatic cursor change. In attack it goes to the teammate on the ball; in defence to the one
// best placed to reach it. cursor.wait blocks it for a moment after a manual switch.
export function autoSwitch(m, slot, taken, cursor, dt = DT) {
  cursor.wait = Math.max(0, (cursor.wait || 0) - dt);
  const me = m.players[slot], o = m.owner >= 0 ? m.players[m.owner] : null;
  const free = q => q.team === me.team && q.role !== 0 && !taken.includes(q.i);
  if (o && o.team === me.team) return o.i !== slot && free(o) && !o.human ? o.i : slot;
  if (cursor.wait > 0 || me.tackleT > 0 || (!o && m.receiver >= 0 && m.players[m.receiver].team === me.team)) return slot;
  const bx = m.ball.x + m.ball.vx * 0.3, bz = m.ball.z + m.ball.vz * 0.3, far = q => hyp(q.x - bx, q.z - bz);
  let best = me, bd = far(me) - 3; // only move for a clearly better player
  for (const q of m.players) if (q.i !== slot && free(q) && !q.human && far(q) < bd) { best = q; bd = far(q); }
  if (best !== me) cursor.wait = 0.6;
  return best.i;
}
