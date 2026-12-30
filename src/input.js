// Keyboard, touch buttons and gamepad, merged into one control state.
const KEYS = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'back', ShiftRight: 'back', KeyQ: 'back', KeyE: 'fwd', Space: 'boost',
};

export function createInput(onAction) {
  const held = new Set(), touch = new Set();
  let thumb = 0; // where the steering thumb is, -1 (left) to 1 (right)
  const actions = { KeyR: 'reset', KeyC: 'camera', KeyM: 'mute', Escape: 'menu', KeyP: 'menu' };
  addEventListener('keydown', (e) => {
    if (KEYS[e.code]) { held.add(e.code); if (!e.target.closest?.('button, select')) e.preventDefault(); }
    if (actions[e.code] && !e.repeat) onAction(actions[e.code]);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => { held.clear(); touch.clear(); thumb = 0; });

  // Fingers are followed across the buttons, so a thumb can roll from gas to boost without lifting.
  const root = document.getElementById('touch'), pad = document.getElementById('steer'), arrows = pad.querySelectorAll('button');
  const fingers = new Map(); // pointer id → button name, or 'steer'
  const show = () => {
    touch.clear();
    for (const name of fingers.values()) if (name) touch.add(name);
    for (const el of root.querySelectorAll('[data-touch]')) el.classList.toggle('on', touch.has(el.dataset.touch));
    if (!touch.has('steer')) thumb = 0;
    arrows[0].classList.toggle('on', thumb < -0.1);
    arrows[1].classList.toggle('on', thumb > 0.1);
  };
  const steerFrom = (e) => {
    const r = pad.getBoundingClientRect();
    // the stage is turned a quarter on phones held upright, so its left-to-right runs down the screen
    const x = r.height > r.width ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    const v = (x * 2 - 1) / 0.62, size = Math.min(1, Math.max(0, Math.abs(v) - 0.08) / 0.92);
    thumb = Math.sign(v) * size ** 1.25;
  };
  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.target.releasePointerCapture?.(e.pointerId);
    const button = e.target.closest('[data-touch]');
    fingers.set(e.pointerId, button ? button.dataset.touch : e.target.closest('#steer') ? 'steer' : '');
    if (fingers.get(e.pointerId) === 'steer') steerFrom(e);
    show();
  });
  addEventListener('pointermove', (e) => {
    const name = fingers.get(e.pointerId);
    if (name === undefined) return;
    if (name === 'steer') steerFrom(e);
    else {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-touch]');
      if (over) fingers.set(e.pointerId, over.dataset.touch); // sliding off the edge keeps the button held
    }
    show();
  });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { if (fingers.delete(e.pointerId)) show(); });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  let padButtons = [];
  return {
    read() {
      const has = (n) => touch.has(n) || [...held].some((k) => KEYS[k] === n);
      const state = {
        throttle: has('gas') || has('boost') ? 1 : 0,
        brake: has('brake') ? 1 : 0,
        steer: (has('right') ? 1 : 0) - (has('left') ? 1 : 0) || thumb,
        lean: (has('back') ? 1 : 0) - (has('fwd') ? 1 : 0),
        boost: has('boost'),
      };
      const pad = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
      if (pad) {
        const dead = (a) => (Math.abs(a) < 0.15 ? 0 : a);
        state.steer ||= dead(pad.axes[0] ?? 0);
        state.lean ||= dead(pad.axes[1] ?? 0);
        state.throttle ||= pad.buttons[7]?.value ?? 0;
        state.brake ||= pad.buttons[6]?.value ?? 0;
        state.boost ||= !!pad.buttons[0]?.pressed;
        const pressed = pad.buttons.map((b) => b.pressed);
        if (pressed[3] && !padButtons[3]) onAction('reset');
        if (pressed[2] && !padButtons[2]) onAction('camera');
        if (pressed[9] && !padButtons[9]) onAction('menu');
        padButtons = pressed;
      }
      return state;
    },
  };
}
