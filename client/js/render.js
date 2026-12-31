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
  let scene, ball, players = [], markers = new Map(), callMarks = [], crowd, spectators = [], cheer = 0, first = true, t = 0, lastBall = null;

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

  const scenery = {
    goli() {
      wall(0, 1.8, canvasTex(128, 64, (g, w, h) => {
        g.fillStyle = '#c9b8a6'; g.fillRect(0, 0, w, h); g.fillStyle = '#a4492f';
        for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * -16; x < w; x += 32) g.fillRect(x + 1, y + 1, 30, 14);
      }, [18, 1]));
      const colors = [0xc97b63, 0x8fb8ad, 0xe3c16f, 0xb3a1c9, 0x9ab77a, 0xd8d2c4];
      for (let i = 0; i < 9; i++) for (const s of [-1]) building(-28 + i * 7, s * (hw + 8), 6.4, 6 + ((i * 7 + s + 5) % 5) * 1.5, 6, colors[(i + s + 7) % 6]);
      for (const x of [-18, -6, 6, 18]) for (const s of [-1]) { cyl(0.12, 8, 0x555555, x, 4, s * (hw + 3.4)); box(0.1, 0.1, 1.4, 0x444444, x, 7.6, s * (hw + 3.4)); }
      box(48, 0.04, 0.04, 0x222222, 0, 7.6, -(hw + 3.4));
    },
    village() {
      const paddy = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#86b83f'; g.fillRect(0, 0, w, h); g.fillStyle = '#c7d455'; for (let y = 4; y < h; y += 10) for (let x = 3; x < w; x += 7) g.fillRect(x, y, 2, 6); }, [14, 8]);
      for (const s of [-1, 1]) { const p = mesh(new THREE.PlaneGeometry(90, 34), new THREE.MeshLambertMaterial({ map: paddy }), 0, 0.01, s * (hw + 24)); p.rotation.x = -Math.PI / 2; }
      for (let i = 0; i < 14; i++) tree(-32 + i * 5, -(hw + 5 + (i % 3) + (i % 2) * 3), 1 + (i % 3) * 0.2);
      for (const [x, z] of [[-30, -8], [-31, 7], [30, -5], [31, 10]]) building(x, z, 5, 2.8, 5, 0xcaa472, 0x8a4b32);
    },
    school() {
      wall(0xd8cdb4, 1.4);
      building(0, -(hw + 9), 34, 7, 6, 0xf0d9a0, null); box(36, 0.5, 7, 0xa0442f, 0, 7.2, -(hw + 9));
      building(31, 0, 6, 4.5, 18, 0xf0d9a0, null);
      cyl(0.08, 7, 0x999999, 0, 3.5, -(hw + 4)); box(2, 1.2, 0.05, 0x006a4e, 1.05, 6.3, -(hw + 4)); cyl(0.36, 0.08, 0xf42a41, 0.95, 6.3, -(hw + 4)).rotation.x = Math.PI / 2;
      for (const x of [-26, 26]) tree(x, -(hw + 6), 1.3);
    },
    club() {
      wall(0x14503a, 0.9);
      for (let r = 0; r < 3; r++) box(36, 0.5 + r * 0.6, 1.2, r % 2 ? 0x3d4450 : 0x2f3540, 0, (0.5 + r * 0.6) / 2, -(hw + 4 + r * 1.2));
      for (const x of [-24, 24]) for (const z of [-17]) { cyl(0.18, 12, 0x777777, x, 6, z); mesh(new THREE.BoxGeometry(2, 1, 0.4), new THREE.MeshBasicMaterial({ color: 0xfffbe6 }), x, 12, z).lookAt(0, 0, 0); }
    },
  };

  function makeCrowd(map) {
    const n = q.crowd, body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.9, 0.3), mat(0xffffff), n), head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 6, 5), mat(0xc68a5e), n);
    const colors = [0xe5533d, 0x2a9d8f, 0xf4a261, 0x457b9d, 0xffffff, 0x8e44ad], c = new THREE.Color();
    spectators = [];
    for (let i = 0; i < n; i++) {
      const s = -1, row = map === 'club' ? i % 3 : (i % 4 < 2 ? 0 : 1);
      spectators.push({ x: -17 + (i * 7.31) % 34, z: s * (hw + (map === 'club' ? 4 + row * 1.2 : 1.3 + row * 0.6)), y: map === 'club' ? 0.5 + row * 0.6 : 0, phase: i * 1.7 });
      body.setColorAt(i, c.setHex(colors[i % colors.length]));
    }
    scene.add(body, head); crowd = { body, head };
  }

  const dummy = new THREE.Object3D();
  function animateCrowd() {
    spectators.forEach((s, i) => {
      const jump = Math.max(0, Math.sin(t * (cheer > 0 ? 11 : 2) + s.phase)) * (cheer > 0 ? 0.45 : 0.05);
      dummy.position.set(s.x, s.y + 0.45 + jump, s.z); dummy.updateMatrix(); crowd.body.setMatrixAt(i, dummy.matrix);
      dummy.position.y += 0.66; dummy.updateMatrix(); crowd.head.setMatrixAt(i, dummy.matrix);
    });
    crowd.body.instanceMatrix.needsUpdate = crowd.head.instanceMatrix.needsUpdate = true;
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
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 66 : 39; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  return {
    setMatch({ settings, kits, players: info, humans = [] }) {
      dispose();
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
      // Broadcast camera: fixed on the side line, sliding with play.
      const me = view.p[you], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
      const narrow = camera.aspect < 1, reach = narrow ? 4 : 11;
      const fx = clamp(clamp(bx * 0.75 + me[0] * 0.25, me[0] - reach, me[0] + reach), -14, 14), fz = bz * 0.6 + me[1] * 0.4;
      const d = 15 + dist * 0.9;
      const want = new THREE.Vector3(fx, d * 0.62, d * 0.8 + fz * 0.3), aim = new THREE.Vector3(fx, 0, fz * 0.65 + 1);
      const k = first ? 1 : 1 - Math.exp(-5 * dt); first = false;
      camPos.lerp(want, k); look.lerp(aim, k);
      camera.position.copy(camPos); camera.lookAt(look);
      renderer.render(scene, camera);
    },
    destroy() { removeEventListener('resize', resize); dispose(); renderer.dispose(); },
  };
}
