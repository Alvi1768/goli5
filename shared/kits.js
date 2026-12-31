export const PATTERNS = ['plain', 'stripes', 'hoops', 'sash', 'halves'];
export const ACCESSORIES = ['none', 'headband', 'armband', 'cap'];
export const MAPS = { goli: 'Dhaka Goli', village: 'Village Field', school: 'School Ground', club: 'Local Club' };
export const DEFAULT_KITS = [
  { name: 'Goli Tigers', c1: '#16c060', c2: '#0b3d24', pattern: 'sash' },
  { name: 'Padma United', c1: '#e8483f', c2: '#f4f1e8', pattern: 'hoops' },
];
export const BOT_NAMES = ['Rafi', 'Tanvir', 'Sakib', 'Nayeem', 'Jisan', 'Arif', 'Mehedi', 'Shuvo', 'Rakib', 'Fahim'];
const colour = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
export const cleanName = (v, d) => (typeof v === 'string' && v.replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '').trim().slice(0, 16)) || d;
export function cleanProfile(p = {}) {
  p = p && typeof p === 'object' ? p : {};
  const k = p.kit && typeof p.kit === 'object' ? p.kit : {};
  return {
    name: cleanName(p.name, 'Player'),
    number: Number.isInteger(p.number) && p.number > 0 && p.number < 100 ? p.number : 10,
    accessory: ACCESSORIES.includes(p.accessory) ? p.accessory : 'none',
    kit: { name: cleanName(k.name, DEFAULT_KITS[0].name), c1: colour(k.c1, DEFAULT_KITS[0].c1), c2: colour(k.c2, DEFAULT_KITS[0].c2), pattern: PATTERNS.includes(k.pattern) ? k.pattern : 'sash' },
  };
}

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export function awayKit(home, away) { // swap in a contrasting kit when the two shirts look alike
  const clash = k => Math.hypot(...rgb(k.c1).map((v, i) => v - rgb(home.c1)[i])) < 110;
  return clash(away) ? { ...away, ...(DEFAULT_KITS.find(k => !clash(k)) || DEFAULT_KITS[1]), name: away.name === home.name ? DEFAULT_KITS[1].name : away.name } : away;
}
export const CURSOR_COLORS = ['#2f8bff', '#ff3d4f', '#ffd21f', '#39e27d', '#c36bff', '#ff9330', '#35e0e0', '#ff6fb5', '#b8d94a', '#ffffff'];
