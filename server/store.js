// Player records in a JSON file. Replace this module to move to Firestore.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const blank = () => ({ matches: 0, wins: 0, losses: 0, draws: 0, goals: 0, assists: 0, cleanSheets: 0, rating: 1000 });

export function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'players.json');
  let data = {};
  if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')); // a corrupt file should stop the server, not be overwritten
  let timer = null;
  const flush = () => {
    clearTimeout(timer); timer = null;
    fs.writeFileSync(file + '.tmp', JSON.stringify(data)); fs.renameSync(file + '.tmp', file);
  };
  const save = () => { timer ||= setTimeout(flush, 500); };
  const view = p => ({ id: p.id, name: p.name, stats: p.stats, history: p.history.slice(-20).reverse() });

  return {
    flush,
    login(id, token, name) {
      let p = typeof id === 'string' && Object.hasOwn(data, id) ? data[id] : null;
      if (!p || typeof token !== 'string' || p.tokenHash !== hash(token)) {
        id = 'G' + crypto.randomBytes(5).toString('hex').toUpperCase(); token = crypto.randomBytes(24).toString('hex');
        p = data[id] = { id, tokenHash: hash(token), name, stats: blank(), history: [] };
      }
      p.name = name; save();
      return { id: p.id, token, profile: view(p) };
    },
    profile: id => (Object.hasOwn(data, id) ? view(data[id]) : null),
    rating: id => data[id]?.stats.rating ?? 1000,
    record(id, r, now = Date.now()) {
      const p = data[id]; if (!p) return 0;
      const s = p.stats, expected = 1 / (1 + 10 ** ((r.oppRating - s.rating) / 400));
      const actual = r.result === 'win' ? 1 : r.result === 'draw' ? 0.5 : 0;
      let delta = 32 * (actual - expected) + Math.min(10, r.goals * 3 + r.assists * 2) + (r.cleanSheet ? 2 : 0);
      if (!r.humanOpponents) delta *= 0.3; // beating bots is worth much less
      delta = Math.round(delta);
      s.matches++; s[r.result === 'win' ? 'wins' : r.result === 'loss' ? 'losses' : 'draws']++;
      s.goals += r.goals; s.assists += r.assists; s.cleanSheets += r.cleanSheet ? 1 : 0;
      s.rating = Math.max(100, s.rating + delta);
      p.history.push({ at: now, score: r.score, result: r.result, goals: r.goals, assists: r.assists, delta });
      if (p.history.length > 500) p.history.shift();
      save(); return delta;
    },
    leaderboard(period, now = Date.now()) {
      const since = period === 'week' ? now - 7 * 864e5 : period === 'month' ? now - 30 * 864e5 : 0;
      return Object.values(data).map(p => {
        const h = since ? p.history.filter(m => m.at >= since) : null;
        const matches = h ? h.length : p.stats.matches;
        const wins = h ? h.filter(m => m.result === 'win').length : p.stats.wins;
        const sum = k => (h ? h.reduce((a, m) => a + m[k], 0) : p.stats[k]);
        return { id: p.id, name: p.name, matches, wins, goals: sum('goals'), assists: sum('assists'),
          winPct: matches ? Math.round(100 * wins / matches) : 0, rating: p.stats.rating, gained: h ? sum('delta') : p.stats.rating - 1000 };
      }).filter(e => e.matches).sort((a, b) => (since ? b.gained - a.gained : b.rating - a.rating)).slice(0, 50);
    },
  };
}
