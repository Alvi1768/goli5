// Builds dist/goli5-solo.html: the offline game (practice, custom, cup) in one file.
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const THREE = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

function wrap(file) {
  const names = [];
  const code = read(file)
    .replace(/^import .*$/gm, '')
    .replace(/^export (async function|function|const|let) (\w+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  return { code, ret: `return { ${names.join(', ')} };` };
}
const mod = (name, file) => { const m = wrap(file); return `const ${name} = (() => {\n${m.code}\n${m.ret}\n})();\n`; };
const render = wrap('client/js/render.js');
const main = read('client/js/main.js').replace(/^import .*$/gm, '').replace("await import('./render.js')", 'await loadRender()');

const script = [
  mod('__sim', 'shared/sim.js'), mod('__kits', 'shared/kits.js'), mod('audio', 'client/js/audio.js'), mod('__input', 'client/js/input.js'), mod('__net', 'client/js/net.js'),
  `const { createMatch, step, snapshot, switchTarget, followPass, DT, FIELD } = __sim;
const { MAPS, DEFAULT_KITS, BOT_NAMES, PATTERNS, ACCESSORIES, cleanProfile, awayKit, CURSOR_COLORS } = __kits;
const { createInput } = __input;
const { createNet } = __net;
async function loadRender() {
const THREE = await import('${THREE}');
${render.code}
${render.ret}
}
`, main,
].join('\n');

const body = read('client/index.html').split('<body>')[1].split('<noscript>')[0];
fs.mkdirSync(new URL('../dist', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../dist/goli5-solo.html', import.meta.url), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>GOLI 5 — The Streets Are Our Stadium</title>
<meta name="claude:search" content="GOLI 5 is a 3D five-a-side Bangladeshi street football game for the browser. Play practice matches, custom matches and a knockout cup against AI teams with keyboard and mouse or touch controls.">
<style>
${read('client/style.css')}
</style>
</head>
<body>
${body}
<script type="module">
window.GOLI_SOLO = true;
${script}
</script>
</body>
</html>
`);
console.log('built dist/goli5-solo.html');
