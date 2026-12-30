// All sounds are synthesised, so there are no audio files to download.
let ctx, master, crowd, noiseBuf, volume = 0.7;
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
function tone(freq, dur, type = 'sine', gain = 0.2, to = freq, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur);
}
function noise(dur, freq, gain, attack = 0.01) {
  if (!ctx) return;
  const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur);
}
export function ambience(on) {
  if (!ctx) return;
  if (!on) { crowd?.stop(); crowd = null; return; }
  if (crowd) return;
  crowd = ctx.createBufferSource(); const f = ctx.createBiquadFilter(), g = ctx.createGain();
  crowd.buffer = noiseBuf; crowd.loop = true; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0.06;
  crowd.connect(f).connect(g).connect(master); crowd.start();
}
export const sfx = {
  click: () => tone(660, 0.07, 'triangle', 0.15, 880),
  kick: (p = 0.5) => { tone(150, 0.12, 'sine', 0.3 + p * 0.4, 50); noise(0.06, 1800, 0.1 + p * 0.15); },
  bounce: (p = 0.5) => tone(110, 0.09, 'sine', 0.1 + p * 0.2, 60),
  tackle: () => noise(0.25, 400, 0.25),
  save: () => noise(0.7, 900, 0.3, 0.15),
  whistle: long => { tone(2300, long ? 1 : 0.3, 'square', 0.07, 2350); tone(2500, long ? 1 : 0.3, 'square', 0.05, 2550); },
  goal: () => { noise(3, 1000, 0.6, 0.3); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.18, f, i * 0.13)); },
};
