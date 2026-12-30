// Keyboard, mouse and touch, turned into one camera-relative input per frame.
export function createInput(canvas, ui) {
  const keys = new Set(); let actions = [], charge = null, touchSprint = false, mouseDown = false, noLock = false;
  const stick = { x: 0, y: 0, id: null };
  const state = { yaw: 0, sensitivity: 1, dist: 9, enabled: false };
  const startCharge = () => { if (charge === null) charge = performance.now(); };
  const power = () => (charge === null ? 0 : Math.min(1, 0.2 + (performance.now() - charge) / 900));
  const endCharge = () => { if (charge !== null) actions.push({ t: 'shoot', power: power() }); charge = null; };
  const act = t => actions.push({ t });

  addEventListener('keydown', e => {
    if (!state.enabled) return;
    if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'KeyQ') act('through');
    if (e.code === 'Space') act('tackle');
    if (e.code === 'Tab') act('switch');
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); charge = null; mouseDown = false; });
  document.addEventListener('pointerlockerror', () => { noLock = true; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    if (!state.enabled || e.sourceCapabilities?.firesTouchEvents) return;
    mouseDown = true;
    if (!document.pointerLockElement && !noLock && canvas.requestPointerLock) { Promise.resolve(canvas.requestPointerLock()).catch(() => { noLock = true; }); return; }
    if (e.button === 0) startCharge();
    if (e.button === 2) act('pass');
  });
  addEventListener('mouseup', e => { mouseDown = false; if (e.button === 0) endCharge(); });
  addEventListener('mousemove', e => { if (state.enabled && (document.pointerLockElement || mouseDown)) state.yaw += e.movementX * 0.003 * state.sensitivity; });
  addEventListener('wheel', e => { if (state.enabled) state.dist = Math.max(5, Math.min(18, state.dist + Math.sign(e.deltaY))); }, { passive: true });

  // swipe on the pitch turns the camera
  let swipe = null;
  canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !swipe) { swipe = { id: e.pointerId, x: e.clientX }; e.preventDefault(); } });
  canvas.addEventListener('pointermove', e => { if (swipe?.id === e.pointerId) { state.yaw += (e.clientX - swipe.x) * 0.008 * state.sensitivity; swipe.x = e.clientX; } });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, e => { if (swipe?.id === e.pointerId) swipe = null; });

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
    const t = b.dataset.act;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); b.setPointerCapture(e.pointerId);
      if (t === 'shoot') startCharge(); else if (t === 'sprint') touchSprint = true; else act(t);
    });
    const up = () => { if (t === 'shoot') endCharge(); if (t === 'sprint') touchSprint = false; };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }

  return {
    state, power,
    reset() { keys.clear(); actions = []; charge = null; touchSprint = false; drop(); },
    read() {
      const k = c => (keys.has(c) ? 1 : 0);
      const f = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - stick.y, s = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + stick.x;
      const c = Math.cos(state.yaw), n = Math.sin(state.yaw);
      return { mx: c * f - n * s, mz: n * f + c * s, aim: state.yaw, sprint: touchSprint || keys.has('ShiftLeft') || keys.has('ShiftRight'), actions: actions.splice(0) };
    },
  };
}
