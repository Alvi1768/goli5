// Copies the offline game and Three.js into the Android app, so it runs without internet.
import fs from 'node:fs';
const at = p => new URL('../' + p, import.meta.url);
const out = 'android/app/src/main/assets/';
const cdn = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
const html = fs.readFileSync(at('dist/goli5-solo.html'), 'utf8');
if (!html.includes(cdn)) throw new Error('Three.js address not found in the build');
fs.mkdirSync(at(out), { recursive: true });
fs.writeFileSync(at(out + 'index.html'), html.replace(cdn, './three.module.min.js'));
fs.copyFileSync(at('node_modules/three/build/three.module.min.js'), at(out + 'three.module.min.js'));
