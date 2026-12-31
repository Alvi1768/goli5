// Keyboard, mouse and touch. The camera is fixed side-on, so directions are screen directions.
export function createInput(canvas, ui) {
  const keys = new Set(); let actions = [], charge = null, touchSprint = false;
  const stick = { x: 0, y: 0, id: null };
  const state = { dist: 9, enabled: false };
  const startCharge = () => { if (charge === null) charge = performance.now(); };
  const power = () => (charge === null ? 0 : Math.min(1, 0.2 + (performance.now() - charge) / 900));
  const endCharge = () => { if (charge !== null) actions.push({ t: 'shoot', power: power() }); charge = null; };
  const act = t => actions.push({ t });
  const KEYS = { KeyQ: 'through', Space: 'tackle', Tab: 'switch', KeyE: 'call' };

  addEventListener('keydown', e => {
    if (!state.enabled) return;
    if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (KEYS[e.code]) act(KEYS[e.code]);
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); charge = null; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (!state.enabled || e.pointerType !== 'mouse') return;
    if (e.button === 0) startCharge();
    if (e.button === 2) act('pass');
  });
  addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) endCharge(); });
  addEventListener('wheel', e => { if (state.enabled) state.dist = Math.max(5, Math.min(18, state.dist + Math.sign(e.deltaY))); }, { passive: true });

  const { joystick, knob, buttons } = ui;
  const moveStick = e => {
    const r = joystick.getBoundingClientRect(), max = r.width / 2;
    let x = (e.clientX - r.left - max) / max, y = (e.clientY - r.top - max) / max; const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    stick.x = x; stick.y = y; knob.style.transform = `translate(${x * max * 0.6}px, ${y * max * 0.6}px)`;
  };
  joystick.addEventListener('pointerdown', e => { stick.id = e.pointerId; joystick.setPointerCapture(e.pointerId); moveStick(e); });
  joystick.addEventListener('pointermove', e => { if (stick.id === e.pointerId) moveStick(e); });
  const drop = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  joystick.addEventListener('pointerup', drop); joystick.addEventListener('pointercancel', drop);
  for (const b of buttons) {
    let held = null; // a button's job can change mid-press, so remember what was pressed
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); b.setPointerCapture(e.pointerId); held = b.dataset.act;
      if (held === 'shoot') startCharge(); else if (held === 'sprint') touchSprint = true; else if (held) act(held);
    });
    const up = () => { if (held === 'shoot') endCharge(); if (held === 'sprint') touchSprint = false; held = null; };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }

  return {
    state, power,
    reset() { keys.clear(); actions = []; charge = null; touchSprint = false; drop(); },
    read() {
      const k = c => (keys.has(c) ? 1 : 0);
      const mx = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + stick.x;
      const mz = k('KeyS') + k('ArrowDown') - k('KeyW') - k('ArrowUp') + stick.y;
      const aim = Math.hypot(mx, mz) > 0.2 ? Math.atan2(mz, mx) : null;
      return { mx, mz, aim, sprint: touchSprint || keys.has('ShiftLeft') || keys.has('ShiftRight'), actions: actions.splice(0) };
    },
  };
}
