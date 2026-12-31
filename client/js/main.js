import { createMatch, step, snapshot, switchTarget, followPass, DT } from '/shared/sim.js';
import { MAPS, DEFAULT_KITS, BOT_NAMES, PATTERNS, ACCESSORIES, cleanProfile, awayKit } from '/shared/kits.js';
import { createNet } from './net.js';
import { createInput } from './input.js';
import * as audio from './audio.js';

const $ = s => document.querySelector(s);
const ui = $('#ui'), hud = $('#hud'), canvas = $('#game');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('goli.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('goli.' + k, JSON.stringify(v)); } catch {} };

let profile = cleanProfile(load('profile', { name: 'Player' + Math.floor(Math.random() * 900 + 100) }));
const settings = { quality: matchMedia('(pointer: coarse)').matches ? 'low' : 'high', volume: 0.7, dist: 9, sensitivity: 1, ...load('settings', {}) };
const setup = { map: 'goli', duration: 180, difficulty: 'normal', side: 0, ...load('setup', {}) };
const SOLO = !!window.GOLI_SOLO; // single-file build with no server
let session = null, stats = null, screenName = '', myId = null, renderer = null;

const input = createInput(canvas, { joystick: $('#joystick'), knob: $('#knob'), buttons: document.querySelectorAll('#pads button') });
function applySettings() { audio.setVolume(settings.volume); input.state.dist = settings.dist; input.state.sensitivity = settings.sensitivity; }
applySettings();

// ---------- tiny DOM helpers (textContent only, so names can never inject HTML) ----------
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? (e[k] = v) : k === 'class' ? (e.className = v) : (e[k] = v);
  e.append(...kids.flat().filter(x => x !== null && x !== false && x !== undefined));
  return e;
}
const button = (text, fn, cls = '') => el('button', { class: cls, onclick: () => { audio.unlock(); audio.sfx.click(); fn(); } }, text);
function show(name, ...content) {
  screenName = name; ui.hidden = false; hud.hidden = true;
  ui.replaceChildren(el('section', { class: 'screen' }, ...content)); ui.scrollTop = 0;
}
const field = (text, control) => el('label', {}, text, control);
function select(options, value, onchange) {
  const s = el('select', { onchange: e => onchange(e.target.value) }, options.map(([v, t]) => el('option', { value: v }, t)));
  s.value = value; return s;
}
const table = (head, rows) => el('table', {}, el('tr', {}, head.map(h => el('th', {}, h))), rows.map(r => el('tr', {}, r.map(c => el('td', {}, String(c))))));

// ---------- network ----------
const net = createNet({
  profile: () => profile,
  onStatus(s) {
    if (s === 'offline' && session?.online) note('Reconnecting…', 3);
    if (s === 'failed') { endSession(); message('Cannot reach the server', 'Check your connection and try again. Practice and tournaments work offline.'); }
  },
  onMessage(m) {
    if (m.type === 'welcome') { myId = m.id; stats = m.profile; if (screenName === 'profile') profileScreen(); }
    if (m.type === 'error') message('Sorry', m.message);
    if (m.type === 'room' && !session) lobby(m);
    if (m.type === 'start') { save('inMatch', true); startOnline(m); }
    if (m.type === 'gone') { // we hold no seat on the server any more
      save('inMatch', false);
      if (session?.online) { endSession(); message('Match over', 'That match finished or your place expired while you were disconnected.'); }
    }
    if (m.type === 'snap' && session?.online) {
      session.buffer.push({ at: performance.now(), s: m.s }); session.tags = m.tags; if (session.buffer.length > 30) session.buffer.shift();
      if (m.you !== session.you) session.you = m.you;
      events(m.ev);
    }
    if (m.type === 'result') { save('inMatch', false); stats = m.profile; results(m.score, m.stats, m.team, `Your goals ${m.goals} · assists ${m.assists} · rating ${m.delta >= 0 ? '+' : ''}${m.delta}`); }
    if (m.type === 'leaderboard' && screenName === 'board') board(m.period, m.rows);
  },
});

// ---------- screens ----------
// Icons are fixed strings from this file, never user text.
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  play: svg('<circle cx="12" cy="12" r="9"/><path d="m12 7.5 4 3-1.5 4.8h-5L8 10.500z"/><path d="M12 3v4.5M21 10.5h-5M17.5 19.500l-3-4.200M6.500 19.500l3-4.200M3 10.500h5"/>'),
  friends: svg('<circle cx="8.5" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 6.5-6s6.500 2 6.500 6"/><path d="M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.500.8 4 2.700 4 5.500"/>'),
  custom: svg('<path d="M4 6h10M18 6h2M4 12h3M11 12h9M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  cup: svg('<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H3c0 4 2 5 4.500 5M17 6h4c0 4-2 5-4.500 5M12 14v4M8 21h8M9 18h6"/>'),
  board: svg('<path d="M4 20V11h4v9M10 20V4h4v16M16 20v-6h4v6M2 20h20"/>'),
  profile: svg('<path d="m8 3-6 4 3 5 2-1v10h10V11l2 1 3-5-6-4c-1 3-7 3-8 0z"/>'),
  settings: svg('<circle cx="12" cy="12" r="3.200"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900 7 7M17 17l2.100 2.100M19.100 4.900 17 7M7 17l-2.100 2.100"/>'),
};
function tile(icon, title, sub, fn, cls = '') {
  const b = button('', fn, 'tile ' + cls);
  b.append(el('span', { class: 'icon', innerHTML: ICONS[icon] }), el('span', { class: 'words' }, el('strong', {}, title), el('small', {}, sub)));
  return b;
}
function menu() {
  net.close();
  const chip = el('div', { class: 'chip' }, el('i', {}, String(profile.number)), el('span', {}, el('strong', {}, profile.name), el('small', {}, profile.kit.name)));
  chip.firstChild.style.background = `linear-gradient(135deg, ${profile.kit.c1} 55%, ${profile.kit.c2} 55%)`;
  show('menu',
    el('header', { class: 'hero' }, el('div', { class: 'ball', innerHTML: ICONS.play }), el('h1', {}, 'GOLI', el('b', {}, '5')), el('p', { class: 'tag' }, 'The Streets Are Our Stadium'), chip),
    el('nav', { class: 'tiles' },
      !SOLO && tile('play', 'Play Now', 'Online match', quickMatch, 'main'),
      !SOLO && tile('friends', 'Play With Friends', 'Room code', friends, 'blue'),
      tile('play', SOLO ? 'Play Now' : 'Practice', '5v5 against the AI', () => setupScreen(SOLO ? 'Play Now' : 'Practice'), SOLO ? 'main' : ''),
      tile('cup', 'Goli Cup', 'Win three in a row', tournament, 'gold'),
      tile('custom', 'Custom Match', 'Your rules', () => setupScreen('Custom Match', true), 'blue'),
      tile('profile', 'My Team', 'Kit and player', profileScreen, 'red'),
      !SOLO && tile('board', 'Leaderboard', 'Top players', () => askBoard('all')),
      tile('settings', 'Settings', 'Graphics, sound', settingsScreen, 'grey')));
  ui.firstChild.classList.add('home');
}
const back = () => button('Back', menu);
function message(title, text) { show('message', el('h2', {}, title), el('p', { class: 'dim' }, text), back()); }

function quickMatch() { show('matchmaking', el('h2', {}, 'Finding players'), el('div', { class: 'spin' }), back()); net.send({ type: 'quick' }); }

function friends() {
  const code = el('input', { placeholder: 'ROOM CODE', maxLength: 5, autocapitalize: 'characters' });
  show('friends', el('h2', {}, 'Play with friends'),
    button('Create private room', () => { net.send({ type: 'create', settings: setup }); }, 'primary'),
    code, button('Join room', () => code.value.trim().length === 5 ? net.send({ type: 'join', code: code.value }) : code.focus()), back());
}

const matchFields = change => [
  field('Pitch', select(Object.entries(MAPS), setup.map, v => change('map', v))),
  field('Duration', select([[180, '3 minutes'], [240, '4 minutes'], [300, '5 minutes']], setup.duration, v => change('duration', Number(v)))),
  field('AI difficulty', select([['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], setup.difficulty, v => change('difficulty', v))),
];

function lobby(room) {
  myId = room.you;
  const me = room.members.find(m => m.id === room.you), host = room.host === room.you;
  const team = t => el('div', { class: 'card' }, el('b', {}, t ? 'Away' : 'Home'), room.members.filter(m => m.team === t).map(m => el('div', {}, m.name + (m.id === room.host && !room.quick ? ' ★' : '') + (m.online ? '' : ' (reconnecting)'))));
  show('lobby', el('h2', {}, room.quick ? 'Matchmaking' : 'Private room'),
    room.quick ? el('p', { class: 'dim' }, `${room.members.length}/10 players · starts in ${room.countdown}s · AI fills empty places`) : el('div', { class: 'code' }, room.code),
    !room.quick && button('Copy invite link', () => { const u = `${location.origin}${location.pathname}?room=${room.code}`; navigator.clipboard?.writeText(u).catch(() => prompt('Invite link', u)) ?? prompt('Invite link', u); }),
    el('div', { class: 'grid' }, team(0), team(1)),
    !room.quick && button('Switch team', () => net.send({ type: 'team', team: 1 - me.team })),
    host && !room.quick && matchFields((k, v) => { setup[k] = v; save('setup', setup); net.send({ type: 'settings', settings: setup }); }),
    !room.quick && !host && el('p', { class: 'dim' }, `${MAPS[room.settings.map]} · ${room.settings.duration / 60} min · ${room.settings.difficulty} AI. Waiting for the host.`),
    host && !room.quick && button('Start match', () => net.send({ type: 'start' }), 'primary'),
    button('Leave', menu));
}

function setupScreen(title, custom) {
  const set = (k, v) => { setup[k] = v; save('setup', setup); };
  show('setup', el('h2', {}, title), matchFields(set),
    custom && field('Your side', select([[0, 'Home'], [1, 'Away']], setup.side, v => set('side', Number(v)))),
    custom && field('Draws', select([['', 'Allowed'], ['1', 'Golden goal']], setup.golden || '', v => set('golden', v))),
    button('Kick off', () => startLocal({ ...setup, side: custom ? setup.side : 0, golden: custom && !!setup.golden }), 'primary'), back());
}

const CUP = [
  { round: 'Quarter-final', name: 'Old Dhaka XI', difficulty: 'easy', map: 'goli', c1: '#2f6fed', c2: '#ffffff', pattern: 'stripes' },
  { round: 'Semi-final', name: 'Sylhet Strikers', difficulty: 'normal', map: 'school', c1: '#f08a24', c2: '#1b1b1b', pattern: 'halves' },
  { round: 'Final', name: 'Chattogram Kings', difficulty: 'hard', map: 'club', c1: '#7b2ff7', c2: '#ffd23f', pattern: 'hoops' },
];
function tournament() {
  const round = load('cup', 0), won = round >= CUP.length;
  show('cup', el('h2', {}, 'Goli Cup'), el('p', { class: 'dim' }, 'Knockout against AI clubs. Level matches go to golden goal.'),
    el('div', { class: 'card' }, CUP.map((c, i) => el('div', {}, `${i < round ? '✅' : i === round ? '▶' : '•'} ${c.round}: ${c.name} (${c.difficulty})`))),
    won ? el('div', { class: 'big' }, '🏆 Champions') : button(`Play ${CUP[round].round}`, () => startLocal({ ...CUP[round], duration: 180, side: 0, golden: true, cup: round, rival: CUP[round] }), 'primary'),
    round > 0 && button('Restart cup', () => { save('cup', 0); tournament(); }), back());
}

function askBoard(period) {
  show('board', el('h2', {}, 'Leaderboard'), el('div', { class: 'spin' }), back());
  net.send({ type: 'leaderboard', period });
}
function board(period, rows) {
  show('board', el('h2', {}, 'Leaderboard'),
    el('div', { class: 'grid' }, [['all', 'Global'], ['week', '7 days'], ['month', '30 days']].map(([p, t]) => button(t, () => askBoard(p), p === period ? 'primary' : ''))),
    el('div', { class: 'card' }, rows.length ? table(['#', 'Player', 'Rating', 'W', 'G', 'A', 'Win%'], rows.map((r, i) => [i + 1, r.name, r.rating, r.wins, r.goals, r.assists, r.winPct])) : 'No ranked matches yet.'), back());
}

function profileScreen() {
  if (!stats && !SOLO) net.send({ type: 'leaderboard' }); // connects, which loads the profile
  const p = structuredClone(profile), s = stats?.stats;
  const text = (v, on, max = 16) => el('input', { value: v, maxLength: max, oninput: e => on(e.target.value) });
  const color = key => el('input', { type: 'color', value: p.kit[key], oninput: e => { p.kit[key] = e.target.value; } });
  show('profile', el('h2', {}, 'Profile'),
    stats && el('p', { class: 'dim' }, `Guest ID ${stats.id}`),
    s ? el('div', { class: 'card' }, table(['Matches', 'W', 'L', 'D', 'Goals', 'Assists', 'Clean', 'Rating'], [[s.matches, s.wins, s.losses, s.draws, s.goals, s.assists, s.cleanSheets, s.rating]])) : SOLO ? null : el('p', { class: 'dim' }, 'Loading online stats…'),
    stats?.history.length ? el('div', { class: 'card' }, table(['Date', 'Result', 'Score', 'G', 'A', '±'], stats.history.map(h => [new Date(h.at).toLocaleDateString(), h.result, h.score, h.goals, h.assists, h.delta]))) : null,
    field('Player name', text(p.name, v => { p.name = v; })),
    field('Number', el('input', { type: 'number', min: 1, max: 99, value: p.number, oninput: e => { p.number = Math.round(Number(e.target.value)); } })),
    field('Accessory', select(ACCESSORIES.map(a => [a, a]), p.accessory, v => { p.accessory = v; })),
    field('Team name', text(p.kit.name, v => { p.kit.name = v; })),
    field('Shirt colour', color('c1')), field('Second colour', color('c2')),
    field('Jersey design', select(PATTERNS.map(a => [a, a]), p.kit.pattern, v => { p.kit.pattern = v; })),
    button('Save', () => { profile = cleanProfile(p); save('profile', profile); menu(); }, 'primary'), back());
}

function settingsScreen() {
  const set = (k, v) => { settings[k] = v; save('settings', settings); applySettings(); };
  const range = (k, min, max, step) => el('input', { type: 'range', min, max, step, value: settings[k], oninput: e => set(k, Number(e.target.value)) });
  show('settings', el('h2', {}, 'Settings'),
    field('Graphics', select([['low', 'Low (mobile performance)'], ['medium', 'Medium'], ['high', 'High']], settings.quality, v => set('quality', v))),
    field('Volume', range('volume', 0, 1, 0.05)), field('Camera distance', range('dist', 5, 18, 1)), field('Camera speed', range('sensitivity', 0.3, 2.5, 0.1)), back());
}

// ---------- match ----------
async function begin(meta, next) {
  show('loading', el('h2', {}, 'Heading to the pitch'), el('div', { class: 'spin' }));
  const token = {}; session = { ...next, meta, token, buffer: [], acc: 0, sent: 0 };
  try {
    const { createRenderer } = await import('./render.js');
    if (session?.token !== token) return;
    renderer?.destroy();
    renderer = createRenderer(canvas, settings.quality);
    renderer.setMatch(meta);
  } catch (e) {
    console.error(e); endSession();
    return message('3D could not start', 'Your browser needs WebGL, and the Three.js files must be reachable.');
  }
  ui.hidden = true; hud.hidden = false;
  input.reset(); input.state.enabled = true; input.state.yaw = session.you < 5 ? 0 : Math.PI;
  $('#t0').textContent = meta.kits[0].name; $('#t1').textContent = meta.kits[1].name;
  $('#c0').style.background = meta.kits[0].c1; $('#c1').style.background = meta.kits[1].c1;
  audio.unlock(); audio.ambience(true);
  last = performance.now();
}

function startLocal(cfg) {
  const match = createMatch({ duration: cfg.duration, difficulty: cfg.difficulty, goldenGoal: cfg.golden, seed: Date.now() });
  const you = cfg.side * 5 + 4;
  const kits = [profile.kit, cfg.rival || DEFAULT_KITS[profile.kit.c1 === DEFAULT_KITS[1].c1 ? 0 : 1]];
  if (cfg.side) kits.reverse();
  kits[1] = awayKit(kits[0], kits[1]);
  const players = Array.from({ length: 10 }, (_, i) => ({ name: BOT_NAMES[i], number: i % 5 + 1, accessory: 'none', bot: true }));
  players[you] = { ...profile, bot: false };
  begin({ settings: cfg, kits, players }, { online: false, match, you, cfg });
}

function startOnline(m) {
  if (m.resumed && session?.online) { session.you = m.you; return; }
  const meta = { settings: m.settings, kits: m.kits, players: m.players };
  begin(meta, { online: true, you: m.you });
}

function endSession() {
  session = null; input.state.enabled = false; hud.hidden = true; ui.hidden = false; audio.ambience(false); $('#notice').textContent = '';
  if (document.pointerLockElement) document.exitPointerLock();
}

let noteTimer;
function note(text, seconds = 2) { $('#notice').textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('#notice').textContent = ''; }, seconds * 1000); }

function events(list) {
  for (const e of list) {
    if (e.t === 'kick' || e.t === 'bounce') audio.sfx[e.t](e.power);
    if (e.t === 'tackle' || e.t === 'save') audio.sfx[e.t]();
    if (e.t === 'whistle') audio.sfx.whistle(e.long);
    if (e.t === 'notice') note(e.text, 1.5);
    if (e.t === 'goal') {
      const name = i => session.meta.players[i]?.name;
      note(e.own ? 'OWN GOAL!' : `GOAL! ${name(e.scorer) || ''}${e.assist >= 0 ? ` (assist ${name(e.assist)})` : ''}`, 3.2);
      audio.sfx.goal(); session.scoringTeam = e.team; renderer?.celebrate();
    }
  }
}

function results(score, st, team, extra) {
  const cfg = session?.cfg, won = score[team] > score[1 - team], draw = score[0] === score[1];
  endSession();
  const total = st[0].possession + st[1].possession || 1;
  const rows = [['Possession %', ...st.map(s => Math.round(100 * s.possession / total))], ...[['Shots', 'shots'], ['On target', 'onTarget'], ['Passes', 'passes'], ['Completed', 'completed'], ['Tackles', 'tackles'], ['Saves', 'saves']].map(([t, k]) => [t, st[0][k], st[1][k]])];
  let next = null;
  if (cfg?.cup !== undefined) { if (won) save('cup', cfg.cup + 1); next = button(won ? 'Continue cup' : 'Try again', tournament, 'primary'); }
  else if (cfg) next = button('Play again', () => startLocal(cfg), 'primary');
  show('results', el('h2', {}, draw ? 'Draw' : won ? 'Victory!' : 'Defeat'), el('div', { class: 'big' }, `${score[0]} - ${score[1]}`),
    extra && el('p', { class: 'dim' }, extra),
    el('div', { class: 'card' }, el('table', {}, rows.map(([t, a, b]) => el('tr', {}, el('td', {}, String(a)), el('th', {}, t), el('td', {}, String(b)))))),
    next, button('Main menu', menu));
}

$('#quit').onclick = () => { save('inMatch', false); endSession(); menu(); };

// Blend the two snapshots either side of "100 ms ago" to hide network jitter.
function interpolated(buf) {
  const when = performance.now() - 100;
  let i = buf.length - 1; while (i > 0 && buf[i - 1].at > when) i--;
  const b = buf[i], a = buf[i - 1] || b;
  const k = b.at === a.at ? 1 : Math.max(0, Math.min(1, (when - a.at) / (b.at - a.at)));
  const mix = (x, y) => (Math.abs(y - x) > 5 ? y : x + (y - x) * k); // big jumps are restarts
  return { ...b.s, ball: b.s.ball.map((v, j) => mix(a.s.ball[j], v)), p: b.s.p.map((p, n) => { const o = a.s.p[n]; return [mix(o[0], p[0]), mix(o[1], p[1]), p[2], p[3], p[4], p[5], p[6]]; }) };
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  if (!session || !renderer || hud.hidden) return;
  let view;
  if (session.online) {
    if (now - session.sent > 33) { session.sent = now; net.send({ type: 'input', ...input.read() }); }
    if (!session.buffer.length) return;
    view = interpolated(session.buffer);
  } else {
    const m = session.match;
    session.acc += dt;
    while (session.acc >= DT && m.phase !== 'ended') {
      session.acc -= DT;
      const cmd = input.read(); // one-shot actions are handed to exactly one tick
      if (cmd.actions.some(a => a.t === 'switch') && m.owner !== session.you) session.you = switchTarget(m, session.you);
      step(m, { [session.you]: cmd });
      events(m.events.splice(0));
      session.you = followPass(m, session.you);
    }
    view = snapshot(m);
    if (m.phase === 'ended') return results(m.score, m.stats, session.you < 5 ? 0 : 1);
  }
  view.scoringTeam = session.scoringTeam; view.tags = session.tags;
  renderer.render(view, session.you, input.state.yaw, input.state.dist, dt);
  const t = Math.ceil(view.time);
  $('#score').textContent = view.score.join(' - ');
  $('#clock').textContent = view.golden ? 'GOLDEN' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('#who').textContent = `${session.meta.players[session.you].name}${session.you % 5 ? '' : ' (keeper)'}${view.owner === session.you ? ' ⚽' : ''}`;
  const mine = view.taker === session.you && view.phase !== 'goal';
  $('#prompt').textContent = mine ? (matchMedia('(pointer: coarse)').matches ? 'Your kick — tap Pass or Shoot' : 'Your kick — click to lock the mouse, then click to shoot or right-click to pass') : '';
  $('#stamina i').style.width = view.p[session.you][5] * 100 + '%';
  $('#power i').style.width = input.power() * 100 + '%';
}
requestAnimationFrame(frame);

const invite = new URLSearchParams(location.search).get('room');
menu();
if (load('inMatch', false)) net.send({ type: 'leaderboard' }); // reconnect and take our seat back
else if (invite) { friends(); net.send({ type: 'join', code: invite.slice(0, 5) }); history.replaceState(null, '', location.pathname); }
