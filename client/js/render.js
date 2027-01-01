import * as THREE from 'three';
import { FIELD } from '/shared/sim.js';
import { CURSOR_COLORS } from '/shared/kits.js';

const { hl, hw, goalHW, goalH, goalDepth, ballR } = FIELD;
const QUALITY = {
  low:    { ratio: 1, shadows: false, crowd: 30, detail: 6, aa: false },
  medium: { ratio: 1.5, shadows: true, crowd: 70, detail: 10, aa: true },
  high:   { ratio: 2, shadows: true, crowd: 140, detail: 16, aa: true },
};
const THEMES = {
  goli:    { sky: 0xd9b48f, ground: '#8d7a62', stripe: '#86735c', apron: 0x6d6259, sun: 0xffd9a8, lines: 0.55 },
  village: { sky: 0x9fd3ff, ground: '#4d9a3c', stripe: '#458d35', apron: 0x6fae3c, sun: 0xfff3d0, lines: 0.6 },
  school:  { sky: 0xbfdcf2, ground: '#7da054', stripe: '#74954d', apron: 0xb59a72, sun: 0xffffff, lines: 0.75 },
  club:    { sky: 0x17233a, ground: '#1f8a45', stripe: '#1b7c3e', apron: 0x2b2f36, sun: 0xdfe8ff, lines: 0.95 },
};

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function speckle(g, w, h, n, alpha) {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${alpha})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}

export function createRenderer(canvas, quality) {
  const q = QUALITY[quality] || QUALITY.medium;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.ratio));
  renderer.shadowMap.enabled = q.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 300);
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();
  let movers = [], scene, ball, players = [], markers = new Map(), callMarks = [], crowd, spectators = [], cheer = 0, first = true, t = 0, lastBall = null;

  const mats = new Map();
  const mat = color => { if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color })); return mats.get(color); };
  function mesh(geo, m, x = 0, y = 0, z = 0, parent = scene, cast = false) {
    const o = new THREE.Mesh(geo, typeof m === 'object' ? m : mat(m)); o.position.set(x, y, z); o.castShadow = cast; parent.add(o); return o;
  }
  const box = (w, h, d, color, x, y, z, parent, cast) => mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z, parent, cast);
  const cyl = (r, h, color, x, y, z, parent, cast) => mesh(new THREE.CylinderGeometry(r, r, h, q.detail), color, x, y, z, parent, cast);

  function pitch(theme) {
    const tex = canvasTex(1024, 666, (g, w, h) => {
      for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? theme.stripe : theme.ground; g.fillRect(i * w / 10, 0, w / 10, h); }
      speckle(g, w, h, 9000, 0.08);
      const s = w / (hl * 2), X = x => (x + hl) * s, Z = z => (z + hw) * s;
      g.strokeStyle = `rgba(255,255,255,${theme.lines})`; g.lineWidth = 4;
      g.strokeRect(2, 2, w - 4, h - 4);
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
      g.beginPath(); g.arc(w / 2, h / 2, 3.5 * s, 0, Math.PI * 2); g.stroke();
      for (const x of [-hl, hl - FIELD.boxX]) g.strokeRect(X(x), Z(-FIELD.boxHW), FIELD.boxX * s, FIELD.boxHW * 2 * s);
    });
    const floor = mesh(new THREE.PlaneGeometry(hl * 2, hw * 2), new THREE.MeshLambertMaterial({ map: tex }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    const apron = mesh(new THREE.PlaneGeometry(160, 130), theme.apron, 0, -0.02, 0); apron.rotation.x = -Math.PI / 2;
  }

  function goal(side) {
    const x = hl * side, back = x + goalDepth * side;
    for (const z of [-goalHW, goalHW]) cyl(0.09, goalH, 0xf4f4f4, x, goalH / 2, z, scene, true);
    cyl(0.09, goalHW * 2, 0xf4f4f4, x, goalH, 0).rotation.x = Math.PI / 2;
    const pts = [], line = (...p) => pts.push(...p);
    for (let z = -goalHW; z <= goalHW + 0.01; z += 0.4) { line(back, 0, z, back, goalH * 0.8, z); line(x, goalH, z, back, goalH * 0.8, z); }
    for (let y = 0; y <= goalH * 0.8 + 0.01; y += 0.32) line(back, y, -goalHW, back, y, goalHW);
    for (const z of [-goalHW, goalHW]) for (let i = 0; i <= 4; i++) line(x, goalH * i / 4, z, back, goalH * 0.8 * i / 4, z);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })));
  }

  function building(x, z, w, h, d, color, roof) {
    box(w, h, d, color, x, h / 2, z);
    if (roof) { const r = mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 2, 4), roof, x, h + 1, z); r.rotation.y = Math.PI / 4; }
    const face = z > 0 ? -1 : 1;
    for (let y = 1.3; y < h - 0.6; y += 1.8) for (let dx = -w / 2 + 1; dx <= w / 2 - 1; dx += 1.8) box(0.8, 0.9, 0.08, 0x2c3a47, x + dx, y, z + face * (d / 2 + 0.02));
  }
  function tree(x, z, s = 1) {
    cyl(0.25 * s, 2.4 * s, 0x6b4a2b, x, 1.2 * s, z);
    const ico = new THREE.IcosahedronGeometry(1.5 * s, 0);
    for (const [dx, dy, dz] of [[0, 3, 0], [0.8, 2.6, 0.3], [-0.7, 2.7, -0.4]]) mesh(ico, 0x2f7d32, x + dx * s, dy * s, z + dz * s);
  }
  function wall(color, height, map) {
    const m = map ? new THREE.MeshLambertMaterial({ map }) : color;
    box(hl * 2 + 8, height, 0.3, m, 0, height / 2, -(hw + 2.6));
    for (const s of [-1, 1]) box(0.3, height, hw * 2 + 5.2, m, s * (hl + 4), height / 2, 0);
  }

  // ---------- Bangladeshi street and village props ----------
  const group = (x, z, turn = 0) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = turn; scene.add(g); return g; };
  function sign(text, w, h, bg, fg, x, y, z, parent = scene) {
    const tex = canvasTex(512, Math.round(512 * h / w), (g, cw, ch) => {
      g.fillStyle = bg; g.fillRect(0, 0, cw, ch); g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(8, 8, cw - 16, ch - 16);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(ch * 0.55)}px sans-serif`; g.fillText(text, cw / 2, ch / 2 + 4, cw - 40);
    });
    return mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }), x, y, z, parent);
  }
  const tinTex = color => canvasTex(128, 64, (g, w, h) => { g.fillStyle = color; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 12) { g.fillStyle = '#0003'; g.fillRect(x, 0, 4, h); g.fillStyle = '#fff3'; g.fillRect(x + 6, 0, 3, h); } });
  const tin = color => new THREE.MeshLambertMaterial({ map: tinTex(color) });
  function wheel(x, y, z, r, parent) { const w = cyl(r, 0.09, 0x151515, x, y, z, parent); w.rotation.x = Math.PI / 2; cyl(r * 0.35, 0.11, 0xb8b8b8, x, y, z, parent).rotation.x = Math.PI / 2; }
  function rickshaw(x, z, turn, hood = 0xd62839) { // cycle rickshaw with a painted hood
    const g = group(x, z, turn);
    for (const s of [-0.55, 0.55]) wheel(-0.55, 0.45, s, 0.45, g);
    wheel(1.1, 0.4, 0, 0.4, g);
    box(1, 0.3, 1.1, 0x1d6fb8, -0.55, 0.85, 0, g); box(0.15, 0.55, 1.1, 0xffc629, -1.0, 1.2, 0, g);
    box(0.7, 0.1, 1.2, hood, -0.75, 2.05, 0, g); box(0.1, 0.65, 1.2, hood, -1.1, 1.75, 0, g); box(0.72, 0.08, 1.22, 0x16a05d, -0.75, 2.14, 0, g);
    box(1.3, 0.07, 0.07, 0x222222, 0.45, 0.8, 0, g); box(0.07, 0.6, 0.6, 0x222222, 1.05, 0.95, 0, g);
    box(0.28, 0.6, 0.4, 0x2a7de1, 0.35, 1.35, 0, g); mesh(new THREE.SphereGeometry(0.19, 8, 8), 0xa56b45, 0.45, 1.83, 0, g);
    return g;
  }
  function cng(x, z, turn) { // green auto-rickshaw
    const g = group(x, z, turn);
    for (const s of [-0.6, 0.6]) wheel(-0.7, 0.32, s, 0.32, g);
    wheel(1, 0.32, 0, 0.32, g);
    box(1.9, 0.75, 1.3, 0x12884b, -0.1, 0.8, 0, g); box(0.5, 0.55, 0.9, 0x12884b, 1.05, 0.75, 0, g);
    box(1.6, 0.14, 1.4, 0x222222, -0.2, 2.0, 0, g); for (const s of [-0.62, 0.62]) { box(0.08, 0.8, 0.08, 0x222222, 0.6, 1.55, s, g); box(0.5, 0.8, 0.06, 0x12884b, -0.75, 1.55, s, g); }
    box(0.1, 0.25, 0.9, 0xffd21f, 1.32, 0.85, 0, g);
    return g;
  }
  function teaStall(x, z, name) { // tong dokan: tin roof, counter, kettle and bench
    const g = group(x, z);
    for (const dx of [-1.6, 1.6]) for (const dz of [-0.8, 0.8]) box(0.12, 2.2, 0.12, 0x6b4a2b, dx, 1.1, dz, g);
    const roof = box(3.9, 0.1, 2.4, tin('#8d99a3'), 0, 2.3, 0, g); roof.rotation.x = 0.12;
    box(3.4, 1, 0.5, 0x7a4e2c, 0, 0.5, 0.7, g); box(3.4, 2, 0.1, tin('#3f7f9a'), 0, 1.1, -0.85, g);
    sign(name, 3.4, 0.6, '#0f5f46', '#ffffff', 0, 2.0, 1.05, g);
    mesh(new THREE.SphereGeometry(0.2, 8, 8), 0xc9ced4, -0.9, 1.2, 0.7, g);
    for (let i = 0; i < 5; i++) cyl(0.11, 0.35, [0xffb703, 0xe63946, 0x8ecae6][i % 3], 0.1 + i * 0.32, 1.18, 0.7, g);
    box(2.6, 0.1, 0.35, 0x5a3b22, 0, 0.45, 1.6, g);
    return g;
  }
  function flag(x, z, h = 5) { // Bangladesh: red disc on bottle green
    cyl(0.06, h, 0xdddddd, x, h / 2, z);
    const tex = canvasTex(150, 90, g => { g.fillStyle = '#006a4e'; g.fillRect(0, 0, 150, 90); g.fillStyle = '#f42a41'; g.beginPath(); g.arc(68, 45, 30, 0, 7); g.fill(); });
    mesh(new THREE.PlaneGeometry(1.8, 1.08), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }), x + 0.96, h - 0.6, z);
  }
  function palm(x, z, s = 1) { // coconut palm
    cyl(0.18 * s, 5 * s, 0x8a6a45, x, 2.5 * s, z);
    for (let i = 0; i < 6; i++) { const g = group(x, z, i * Math.PI / 3); g.position.y = 5 * s; const leaf = box(2.3 * s, 0.07, 0.45 * s, i % 2 ? 0x2f8a3a : 0x3b9b45, 1.05 * s, -0.25 * s, 0, g); leaf.rotation.z = -0.3; }
    for (const d of [-0.2, 0.2]) mesh(new THREE.SphereGeometry(0.2 * s, 6, 6), 0x6b8e23, x + d, 4.75 * s, z + 0.2);
  }
  function banana(x, z) {
    cyl(0.14, 1.6, 0x7d9c4a, x, 0.8, z);
    for (let i = 0; i < 5; i++) { const g = group(x, z, i * 1.26); g.position.y = 1.7; const leaf = box(1.3, 0.05, 0.55, 0x4caf50, 0.55, 0.15, 0, g); leaf.rotation.z = 0.35 - (i % 3) * 0.3; }
  }
  function tinHouse(x, z, w, wallColor, roofColor) {
    box(w, 2.2, 3.4, tin(wallColor), x, 1.1, z); box(0.9, 1.5, 0.1, 0x4a3120, x - w / 5, 0.75, z + 1.75); box(0.8, 0.7, 0.1, 0x1f3a4d, x + w / 4, 1.3, z + 1.75);
    const m = tin(roofColor);
    for (const s of [-1, 1]) { const r = box(w + 0.5, 0.1, 2.2, m, x, 2.65, z + s * 0.95); r.rotation.x = s * 0.45; }
  }
  function bunting(y, z, from = -20, to = 20) { // festival paper flags on a string
    box(to - from, 0.03, 0.03, 0x333333, (from + to) / 2, y, z);
    const colors = [0x006a4e, 0xf42a41, 0xffd21f, 0x2a7de1];
    for (let x = from, i = 0; x < to; x += 1.1, i++) box(0.35, 0.4, 0.02, colors[i % 4], x, y - 0.22, z);
  }
  function road(z, color) { const r = mesh(new THREE.PlaneGeometry(80, 4.2), color, 0, 0.005, z); r.rotation.x = -Math.PI / 2; }
  const traffic = (o, speed) => movers.push({ o, speed });

  const scenery = {
    goli() { // old Dhaka lane: brick wall, street with rickshaws, shops, flats with rooftop tanks
      wall(0, 1.1, canvasTex(128, 64, (g, w, h) => {
        g.fillStyle = '#c9b8a6'; g.fillRect(0, 0, w, h); g.fillStyle = '#a4492f';
        for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * -16; x < w; x += 32) g.fillRect(x + 1, y + 1, 30, 14);
      }, [18, 1]));
      for (const [text, x] of [['গলি ফাইভ', -9], ['এখানে পোস্টার লাগাবেন না', 9]]) sign(text, 6, 0.8, '#f1ead8', '#a11d2b', x, 0.65, -(hw + 2.42));
      road(-(hw + 4.3), 0x4a4a4e);
      traffic(rickshaw(-20, -(hw + 3.7), 0), 1.6); traffic(rickshaw(6, -(hw + 3.7), 0, 0x7b2cbf), 1.6); traffic(cng(14, -(hw + 5.1), Math.PI), -2.6);
      rickshaw(-25, 4, 1.4, 0x0077b6); cng(25, -5, -1.7);
      const shops = ['রহিম চা স্টল', 'মুদি দোকান', 'বিসমিল্লাহ হোটেল', 'ফুচকা ঘর', 'মোবাইল রিচার্জ', 'সেলুন', 'ভাই ভাই স্টোর'];
      const colors = [0xc97b63, 0x8fb8ad, 0xe3c16f, 0xb3a1c9, 0x9ab77a, 0xd8d2c4];
      shops.forEach((name, i) => {
        const x = -27 + i * 9, z = -(hw + 7.6), h = 5 + (i * 7 % 3) * 1.6;
        building(x, z - 1.2, 8, h, 3.4, colors[i % colors.length]);
        sign(name, 6, 0.95, ['#0f5f46', '#b5172c', '#1d4e89'][i % 3], '#ffffff', x, 2.45, z + 0.9);
        box(6.4, 0.08, 1.3, tin(i % 2 ? '#8d99a3' : '#b7553f'), x, 1.85, z + 1.1);
        cyl(0.55, 0.9, 0x1b1b1b, x + 2, h + 0.45, z - 1.2);
        for (let k = 0; k < 4; k++) box(0.5, 0.6, 0.05, [0xe63946, 0x2a9d8f, 0xffb703, 0x457b9d][(i + k) % 4], x - 2.6 + k * 0.7, h - 1.1, z + 0.75);
      });
      for (const x of [-20, -7, 7, 20]) { cyl(0.13, 7, 0x6f6f6f, x, 3.5, -(hw + 3.2)); box(0.1, 0.1, 1.6, 0x444444, x, 6.6, -(hw + 3.2)); box(0.5, 0.35, 0.3, 0x777777, x, 5.6, -(hw + 3.2)); }
      for (const [y, dz] of [[6.6, 2.6], [6.3, 3.3], [6.0, 3.9], [5.4, 3.0]]) box(48, 0.03, 0.03, 0x111111, 0, y, -(hw + dz));
      flag(-14.5, -(hw + 7)); flag(14.5, -(hw + 7)); bunting(3.6, -(hw + 3));
    },
    village() { // paddy, pond with a boat, tin-roof homes, haystacks, cows, palms
      const paddy = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#86b83f'; g.fillRect(0, 0, w, h); g.fillStyle = '#c7d455'; for (let y = 4; y < h; y += 10) for (let x = 3; x < w; x += 7) g.fillRect(x, y, 2, 6); }, [14, 8]);
      for (const [z, d] of [[-(hw + 27), 34], [hw + 24, 34]]) { const p = mesh(new THREE.PlaneGeometry(90, d), new THREE.MeshLambertMaterial({ map: paddy }), 0, 0.01, z); p.rotation.x = -Math.PI / 2; }
      road(-(hw + 3.6), 0xa9804f);
      traffic(rickshaw(-18, -(hw + 3.6), 0), 1.3);
      const pond = mesh(new THREE.PlaneGeometry(15, 4.6), 0x3f88a8, 1, 0.02, -(hw + 8.3)); pond.rotation.x = -Math.PI / 2;
      const boat = group(0, -(hw + 8.3)); box(2.6, 0.3, 0.8, 0x6b4226, 0, 0.2, 0, boat); for (const s of [-1, 1]) { const tip = box(0.9, 0.16, 0.45, 0x6b4226, s * 1.6, 0.4, 0, boat); tip.rotation.z = s * 0.4; } box(0.9, 0.35, 0.7, 0xc9a45c, 0, 0.6, 0, boat);
      traffic(boat, 0.25);
      tinHouse(-19, -(hw + 8), 5.4, '#4f8f8b', '#9aa4ac'); tinHouse(-12.4, -(hw + 9.5), 4.6, '#b9823f', '#a4492f'); tinHouse(14, -(hw + 8.5), 5.4, '#8d99a3', '#b7553f'); tinHouse(21, -(hw + 7.5), 4.4, '#5d7ea8', '#9aa4ac');
      for (const x of [-9, 10]) { cyl(0.08, 2.6, 0x6b4a2b, x, 1.3, -(hw + 6.4)); mesh(new THREE.ConeGeometry(1.25, 2.1, 10), 0xd9b44a, x, 1.05, -(hw + 6.4)); }
      for (const x of [17.5, -15]) { const c = group(x, -(hw + 5.8), x > 0 ? 2.8 : 0.3); box(1.4, 0.7, 0.6, x > 0 ? 0x8b5a2b : 0xe8ded0, 0, 0.9, 0, c); box(0.45, 0.45, 0.4, 0x6d4421, 0.9, 1.15, 0, c); for (const dx of [-0.5, 0.5]) for (const dz of [-0.2, 0.2]) box(0.14, 0.6, 0.14, 0x3b2a1a, dx, 0.3, dz, c); }
      for (let i = 0; i < 11; i++) palm(-30 + i * 6, -(hw + 11.5 + (i % 3)), 0.85 + (i % 3) * 0.12);
      for (let i = 0; i < 9; i++) banana(-25 + i * 6.2, -(hw + 5.6 + (i % 2) * 0.7));
      for (const [x, z] of [[-26, -6], [-27, 6], [26, -8], [27, 7]]) banana(x, z);
      tinHouse(-30, -3, 4.4, '#b9823f', '#9aa4ac'); flag(-6, -(hw + 5.4), 4.5);
    },
    school() { // school yard with a Shaheed Minar, long tin-roof classrooms and flags
      wall(0xc9553d, 0.9);
      for (const x of [-13, 13]) {
        box(17, 3.2, 4, 0xf0d9a0, x, 1.6, -(hw + 10)); const m = tin('#a4492f');
        for (const s of [-1, 1]) { const r = box(17.6, 0.1, 2.5, m, x, 3.75, -(hw + 10) + s * 1.1); r.rotation.x = s * 0.45; }
        for (let i = -3; i <= 3; i++) box(0.9, i % 3 ? 0.9 : 1.9, 0.1, i % 3 ? 0x2c3a47 : 0x1d6b4a, x + i * 2.3, i % 3 ? 1.6 : 0.95, -(hw + 7.95));
      }
      sign('সোনার বাংলা উচ্চ বিদ্যালয়', 9, 0.9, '#ffffff', '#0f5f46', -13, 2.75, -(hw + 7.9));
      sign('শিক্ষাই জাতির মেরুদণ্ড', 7, 0.8, '#0f5f46', '#ffffff', 13, 2.75, -(hw + 7.9));
      // Shaheed Minar: a tall bowed centre frame, two lower ones each side and a red sun
      const z = -(hw + 5.6); box(7, 0.3, 2.2, 0xb8b0a4, 0, 0.15, z);
      for (const [x, h, w] of [[0, 3.6, 1.3], [-1.7, 2.6, 0.9], [1.7, 2.6, 0.9], [-2.9, 2, 0.7], [2.9, 2, 0.7]]) { for (const s of [-1, 1]) box(0.13, h, 0.13, 0xf4f4f4, x + s * w / 2, h / 2 + 0.3, z); box(w + 0.13, 0.13, 0.13, 0xf4f4f4, x, h + 0.3, z); for (const d of [-0.18, 0.18]) box(0.04, h, 0.04, 0xdddddd, x + d, h / 2 + 0.3, z); }
      cyl(0.95, 0.08, 0xf42a41, 0, 2.6, z - 0.3).rotation.x = Math.PI / 2;
      flag(-6, -(hw + 4.6), 5.2); flag(6, -(hw + 4.6), 5.2);
      for (const x of [-24, 24]) palm(x, -(hw + 6), 1.1);
      for (const x of [-20, 20]) tree(x, -(hw + 5.4), 0.9);
      teaStall(27, -9, 'ঝালমুড়ি'); rickshaw(-26, 5, 1.5);
    },
    club() { // neighbourhood club ground set up for a tournament night
      wall(0x14503a, 0.9);
      for (let r = 0; r < 3; r++) box(36, 0.5 + r * 0.6, 1.2, r % 2 ? 0x3d4450 : 0x2f3540, 0, (0.5 + r * 0.6) / 2, -(hw + 4 + r * 1.2));
      const tent = canvasTex(256, 64, (g, w, h) => { for (let x = 0; x < w; x += 32) { g.fillStyle = (x / 32) % 2 ? '#f42a41' : '#ffd21f'; g.fillRect(x, 0, 32, h); } });
      box(38, 1.3, 0.1, new THREE.MeshLambertMaterial({ map: tent }), 0, 3.4, -(hw + 7.4));
      for (let x = -18; x <= 18; x += 6) cyl(0.08, 4, 0x9a8b6a, x, 2, -(hw + 7.3));
      sign('আন্তঃমহল্লা ফুটবল টুর্নামেন্ট', 15, 1.25, '#0f5f46', '#ffd21f', 0, 3.4, -(hw + 7.3));
      for (let i = 0; i < 6; i++) sign(['মায়ের দোয়া স্টোর', 'গলি ফাইভ ক্লাব', 'খেলবে তরুণ'][i % 3], 5, 0.65, '#ffffff', ['#b5172c', '#0f5f46', '#1d4e89'][i % 3], -15 + i * 6, 0.55, -(hw + 2.42));
      bunting(5, -(hw + 6)); bunting(4.4, -(hw + 3.2));
      for (const x of [-24, 24]) for (const z of [-17]) { cyl(0.18, 12, 0x777777, x, 6, z); mesh(new THREE.BoxGeometry(2, 1, 0.4), new THREE.MeshBasicMaterial({ color: 0xfffbe6 }), x, 12, z).lookAt(0, 0, 0); }
      teaStall(-25.5, -8, 'চা সিঙ্গারা'); flag(-20, -(hw + 3.6)); flag(20, -(hw + 3.6)); cng(26, 3, -1.6);
    },
  };

  function makeCrowd(map) {
    const n = q.crowd, legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.55, 0.28), mat(0xffffff), n), body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.9, 0.3), mat(0xffffff), n), head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 6, 5), mat(0xc68a5e), n);
    const colors = [0xe5533d, 0x2a9d8f, 0xf4a261, 0x457b9d, 0xffffff, 0x8e44ad], c = new THREE.Color();
    spectators = [];
    for (let i = 0; i < n; i++) {
      const s = -1, row = map === 'club' ? i % 3 : (i % 4 < 2 ? 0 : 1);
      spectators.push({ x: -17 + (i * 7.31) % 34, z: s * (hw + (map === 'club' ? 4 + row * 1.2 : 1.3 + row * 0.6)), y: map === 'club' ? 0.5 + row * 0.6 : 0, phase: i * 1.7 });
      body.setColorAt(i, c.setHex(colors[i % colors.length]));
      legs.setColorAt(i, c.setHex([0x1d4e89, 0x0f5f46, 0x7a1f3d, 0x444444, 0x6b4a2b][i * 3 % 5]));
    }
    scene.add(legs, body, head); crowd = { legs, body, head };
  }

  const dummy = new THREE.Object3D();
  function animateCrowd() {
    spectators.forEach((s, i) => {
      const jump = Math.max(0, Math.sin(t * (cheer > 0 ? 11 : 2) + s.phase)) * (cheer > 0 ? 0.45 : 0.05);
      dummy.position.set(s.x, s.y + 0.28 + jump, s.z); dummy.updateMatrix(); crowd.legs.setMatrixAt(i, dummy.matrix);
      dummy.position.y += 0.62; dummy.scale.set(1, 0.75, 1); dummy.updateMatrix(); crowd.body.setMatrixAt(i, dummy.matrix); dummy.scale.set(1, 1, 1);
      dummy.position.y += 0.52; dummy.updateMatrix(); crowd.head.setMatrixAt(i, dummy.matrix);
    });
    crowd.legs.instanceMatrix.needsUpdate = crowd.body.instanceMatrix.needsUpdate = crowd.head.instanceMatrix.needsUpdate = true;
  }

  function jersey(kit, keeper, number) {
    const c1 = keeper ? '#f2c318' : kit.c1, c2 = keeper ? '#222222' : kit.c2;
    const draw = num => (g, w, h) => {
      g.fillStyle = c1; g.fillRect(0, 0, w, h); g.fillStyle = c2;
      if (kit.pattern === 'stripes') for (let x = 8; x < w; x += 32) g.fillRect(x, 0, 14, h);
      if (kit.pattern === 'hoops') for (let y = 12; y < h; y += 36) g.fillRect(0, y, w, 16);
      if (kit.pattern === 'sash') { g.beginPath(); g.moveTo(0, 0); g.lineTo(36, 0); g.lineTo(w, h); g.lineTo(w - 36, h); g.fill(); }
      if (kit.pattern === 'halves') g.fillRect(w / 2, 0, w / 2, h);
      if (num) { g.font = 'bold 76px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.strokeStyle = '#000'; g.strokeText(num, w / 2, h / 2); g.fillStyle = '#fff'; g.fillText(num, w / 2, h / 2); }
    };
    const front = new THREE.MeshLambertMaterial({ map: canvasTex(128, 128, draw()) });
    const back = new THREE.MeshLambertMaterial({ map: canvasTex(128, 128, draw(String(number))) });
    return { faces: [front, back, front, front, front, front], shorts: c2, sleeve: c1 };
  }

  function label(text, color) {
    const tex = canvasTex(256, 64, g => { g.font = 'bold 32px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = '#000c'; g.strokeText(text, 128, 32); g.fillStyle = color; g.fillText(text, 128, 32); });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(2, 0.5, 1); s.position.y = 2.35; return s;
  }

  // The model faces +x. Limbs hang from pivot groups so they can swing.
  function makePlayer(info, kit, keeper) {
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const k = jersey(kit, keeper, info.number), skin = 0xb87a50;
    const limb = (y, z, len, r, color, end) => {
      const p = new THREE.Group(); p.position.set(0, y, z); body.add(p);
      cyl(r, len * 0.55, color, 0, -len * 0.275, 0, p, true); cyl(r * 0.8, len * 0.45, skin, 0, -len * 0.775, 0, p, true);
      box(end[0], end[1], end[2], end[3], end[4], -len, 0, p, true); return p;
    };
    const legs = [-0.14, 0.14].map(z => limb(0.85, z, 0.8, 0.11, k.shorts, [0.28, 0.12, 0.16, 0x161616, 0.07]));
    const arms = [-0.37, 0.37].map(z => limb(1.45, z, 0.62, 0.08, k.sleeve, keeper ? [0.16, 0.18, 0.18, 0xffffff, 0] : [0.1, 0.1, 0.1, skin, 0]));
    mesh(new THREE.BoxGeometry(0.34, 0.65, 0.56), k.faces[0], 0, 1.17, 0, body, true).material = k.faces;
    mesh(new THREE.SphereGeometry(0.21, q.detail, q.detail), skin, 0, 1.72, 0, body, true);
    mesh(new THREE.SphereGeometry(0.22, q.detail, q.detail, 0, Math.PI * 2, 0, Math.PI * 0.45), 0x151210, -0.02, 1.75, 0, body);
    if (info.accessory === 'headband') cyl(0.225, 0.07, 0xffffff, 0, 1.79, 0, body);
    if (info.accessory === 'armband') cyl(0.1, 0.1, 0xffd23f, 0, -0.18, 0, arms[0]);
    if (info.accessory === 'cap') { cyl(0.23, 0.12, 0xd62828, 0, 1.89, 0, body); box(0.2, 0.04, 0.24, 0xd62828, 0.24, 1.85, 0, body); }
        scene.add(root);
    return { root, body, legs, arms, run: 0 };
  }

  // One cursor per human: coloured ring, arrow and name, like a console co-op game.
  function makeMarker(colorIndex, name) {
    const color = CURSOR_COLORS[colorIndex % CURSOR_COLORS.length], g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const r = mesh(new THREE.RingGeometry(0.62, 0.8, 28), m, 0, 0.03, 0, g); r.rotation.x = -Math.PI / 2;
    const arrow = mesh(new THREE.ConeGeometry(0.22, 0.34, 3), m, 0, 2.35, 0, g); arrow.rotation.x = Math.PI;
    const tag = label(name, color); tag.position.y = 2.95; tag.scale.set(3.8, 0.95, 1); g.add(tag);
    g.visible = false; scene.add(g); return g;
  }

  function dispose() {
    scene?.traverse(o => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); }
    });
    mats.clear();
  }

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 66 : 41; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  return {
    setMatch({ settings, kits, players: info, humans = [] }) {
      dispose(); movers = [];
      const theme = THEMES[settings.map] || THEMES.goli;
      scene = new THREE.Scene(); scene.background = new THREE.Color(theme.sky); scene.fog = new THREE.Fog(theme.sky, 55, 130);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x5a4a3a, 1.5));
      const sun = new THREE.DirectionalLight(theme.sun, 1.8); sun.position.set(-18, 30, 14); sun.castShadow = q.shadows;
      Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 20, bottom: -20, near: 1, far: 80 }); sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
      scene.add(sun);
      pitch(theme); goal(-1); goal(1); scenery[settings.map in scenery ? settings.map : 'goli'](); makeCrowd(settings.map);
      players = info.map((p, i) => makePlayer(p, kits[i < 5 ? 0 : 1], i % 5 === 0));
      ball = mesh(new THREE.SphereGeometry(ballR, 16, 12), new THREE.MeshLambertMaterial({ map: canvasTex(128, 64, (g, w, h) => {
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#151515';
        for (let i = 0; i < 10; i++) { g.beginPath(); g.arc(i * 26 % w + 6, i % 2 ? 18 : 46, 7, 0, 7); g.fill(); }
      }) }), 0, ballR, 0, scene, true);
      markers = new Map(humans.map(h => [h.color, makeMarker(h.color, h.name)]));
      callMarks = Array.from({ length: 2 }, () => { const s = label('PASS!', '#ffd21f'); s.visible = false; scene.add(s); return s; });
      first = true; lastBall = null; cheer = 0; resize();
    },
    celebrate() { cheer = 3.5; },
    render(view, you, dist, dt) {
      t += dt; cheer -= dt;
      view.p.forEach(([x, z, dir, speed, anim, , diveZ], i) => {
        const m = players[i]; m.root.position.set(x, 0, z); m.root.rotation.y = -dir;
        m.run += speed * dt * 1.9;
        const swing = Math.sin(m.run) * Math.min(1, speed / 6);
        m.legs[0].rotation.z = swing; m.legs[1].rotation.z = -swing;
        m.arms[0].rotation.set(0, 0, -swing * 0.8); m.arms[1].rotation.set(0, 0, swing * 0.8);
        m.body.rotation.set(0, 0, -Math.min(0.2, speed * 0.02)); m.body.position.y = 0;
        if (anim === 1) { m.body.rotation.z = 1.15; m.body.position.y = -0.15; m.legs[1].rotation.z = 1.4; }        // slide tackle
        if (anim === 2) { const side = Math.sign(diveZ * Math.cos(dir)) || 1; m.body.rotation.x = side * 1.2; m.body.position.y = 0.3; m.arms[0].rotation.z = m.arms[1].rotation.z = 2.8; } // keeper dive
        if (anim === 3) m.legs[1].rotation.z = 1.3;                                                              // kick
        if (anim === 4) m.body.rotation.z = -0.9;                                                                // tackled
        if (view.phase === 'goal' && view.scoringTeam === (i < 5 ? 0 : 1)) { m.body.position.y = Math.abs(Math.sin(t * 7 + i)) * 0.5; m.arms[0].rotation.x = -2.6; m.arms[1].rotation.x = 2.6; }
      });
      for (const g of markers.values()) g.visible = false;
      for (const [slot, color, online] of view.cursors || []) {
        const g = markers.get(color); if (!g || !online) continue;
        g.visible = true; g.position.set(view.p[slot][0], 0, view.p[slot][1]);
      }
      callMarks.forEach((s, i) => { const slot = view.calls?.[i]; s.visible = slot !== undefined; if (s.visible) s.position.set(view.p[slot][0], 3.4, view.p[slot][1]); });
      const [bx, by, bz] = view.ball;
      ball.position.set(bx, by, bz);
      if (lastBall) { ball.rotation.z -= (bx - lastBall[0]) / ballR; ball.rotation.x += (bz - lastBall[1]) / ballR; }
      lastBall = [bx, bz];
      animateCrowd();
      for (const m of movers) { m.o.position.x += m.speed * dt; if (Math.abs(m.o.position.x) > 34) m.o.position.x = -34 * Math.sign(m.speed); }
      // Broadcast camera: fixed on the side line, sliding with play.
      const me = view.p[you], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
      const narrow = camera.aspect < 1, reach = narrow ? 4 : 11;
      const fx = clamp(clamp(bx * 0.75 + me[0] * 0.25, me[0] - reach, me[0] + reach), -14, 14), fz = bz * 0.6 + me[1] * 0.4;
      const d = 15 + dist * 0.9;
      const want = new THREE.Vector3(fx, d * 0.53, d * 0.84 + fz * 0.3), aim = new THREE.Vector3(fx, 0, fz * 0.65 - 2);
      const k = first ? 1 : 1 - Math.exp(-5 * dt); first = false;
      camPos.lerp(want, k); look.lerp(aim, k);
      camera.position.copy(camPos); camera.lookAt(look);
      renderer.render(scene, camera);
    },
    destroy() { removeEventListener('resize', resize); dispose(); renderer.dispose(); },
  };
}
