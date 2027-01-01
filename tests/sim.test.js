import assert from 'node:assert/strict';
import { createMatch, step, autoSwitch, shoot, pass, FIELD, DT, snapshot } from '../shared/sim.js';
const run = (m, s, inputs = {}) => { for (let i = 0; i < s / DT; i++) step(m, typeof inputs === 'function' ? inputs() : inputs); };
const openPlay = () => { const m = createMatch(); m.phase = 'play'; m.taker = -1; m.owner = -1; for (const p of m.players) { p.x = -5 + p.i; p.z = 11; p.noPick = 99; } return m; };
const test = (name, fn) => { fn(); console.log('ok -', name); };

test('ball bounces and friction stops it', () => {
  const m = openPlay(); Object.assign(m.ball, { x: 0, y: 4, z: 0, vx: 3 });
  let bounced = false; for (let i = 0; i < 600; i++) { step(m); bounced ||= m.events.some(e => e.t === 'bounce'); }
  assert(bounced); assert(Math.abs(m.ball.vx) < 0.5); assert(Math.abs(m.ball.y - FIELD.ballR) < 0.01);
});
test('goal is detected, scored once, then kick-off', () => {
  const m = openPlay(); Object.assign(m.ball, { x: 18, y: 0.5, z: 0, vx: 20 }); m.lastTouch = 4;
  run(m, 0.5); assert.deepEqual(m.score, [1, 0]); assert.equal(m.phase, 'goal'); assert.equal(m.players[4].goals, 1);
  run(m, 3.5); assert.equal(m.phase, 'kickoff'); assert.equal(m.players[m.owner].team, 1);
});
test('post rejects the ball', () => {
  const m = openPlay(); Object.assign(m.ball, { x: 18, y: 0.3, z: FIELD.goalHW, vx: 20 }); run(m, 0.4);
  assert.deepEqual(m.score, [0, 0]); assert(m.ball.x < FIELD.hl);
});
for (const [label, x, z, vx, vz, last] of [['Kick-in', 0, 12, 0, 20, 4], ['Goal kick', 19, 8, 20, 0, 4], ['Corner', 19, 8, 20, 0, 9]]) {
  test(label + ' is awarded', () => {
    const m = openPlay(); Object.assign(m.ball, { x, z, vx, vz, y: 0.3 }); m.lastTouch = last;
    let seen = false; for (let i = 0; i < 40; i++) { step(m); seen ||= m.events.some(e => e.text === label); }
    assert(seen);
  });
}
test('shot power changes speed; pass needs the ball', () => {
  const speed = power => { const m = createMatch(); shoot(m, m.players[4], power, 0); return Math.hypot(m.ball.vx, m.ball.vz); };
  assert(speed(1) > speed(0.2) + 8);
  const m = createMatch(); assert.equal(pass(m, m.players[0], 0), false);
});
test('human input moves the controlled player', () => {
  const m = openPlay(); const p = m.players[1]; p.x = 0; p.z = 0;
  run(m, 1, { 1: { mx: 0, mz: -1, sprint: true } }); assert(p.z < -5); assert(p.stamina < 1);
});
test('AI holder passes to the teammate who calls', () => {
  const m = openPlay(), a = m.players[1], c = m.players[3];
  a.x = -6; a.z = 0; c.x = 4; c.z = 5; a.noPick = c.noPick = 0; m.owner = 1; a.think = 9; Object.assign(m.ball, { x: -5.3, z: 0 });
  step(m, { 3: { actions: [{ t: 'call' }] } }); step(m, { 3: {} });
  assert.equal(m.receiver, 3); run(m, 1.2, { 3: {} }); assert.equal(m.owner, 3);
});
test('auto switch: to the ball winner, to the closest defender, never onto another human', () => {
  const m = openPlay(), P = m.players; Object.assign(m.ball, { x: 0, z: 0 });
  P.forEach(q => { q.x = 15; q.z = 10; }); P[1].x = -12; P[2].x = 1; P[2].z = 0;
  m.owner = 3; assert.equal(autoSwitch(m, 1, [], {}), 3);
  m.owner = 7; assert.equal(autoSwitch(m, 1, [], {}), 2);
  assert.equal(autoSwitch(m, 1, [2], {}) === 2, false);
  assert.equal(autoSwitch(m, 1, [], { wait: 2 }), 1);
  m.owner = 1; assert.equal(autoSwitch(m, 1, [], {}), 1);
});
for (const difficulty of ['easy', 'normal', 'hard']) {
  test(`full AI match, ${difficulty}: ends, stays finite, plays football`, () => {
    let goals = 0, shots = 0, passes = 0, done = 0, saves = 0, tackles = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = createMatch({ duration: 180, difficulty, seed: seed * 977 });
      let n = 0; while (m.phase !== 'ended' && n++ < 60 * 600) { step(m); m.events.length = 0; }
      assert.equal(m.phase, 'ended'); assert(JSON.stringify(snapshot(m)).indexOf('null') < 0);
      goals += m.score[0] + m.score[1];
      for (const s of m.stats) { shots += s.shots; passes += s.passes; done += s.completed; saves += s.saves; tackles += s.tackles; }
    }
    console.log(`   per match: goals ${(goals / 6).toFixed(1)}, shots ${(shots / 6).toFixed(1)}, passes ${(passes / 6).toFixed(1)} (${Math.round(100 * done / passes)}% completed), saves ${(saves / 6).toFixed(1)}, tackles ${(tackles / 6).toFixed(1)}`);
    assert(shots > 12 && passes > 60 && goals > 0 && saves > 0);
  });
}
