// Keyboard, touch buttons and gamepad, merged into one control state.
const KEYS = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'back', ShiftRight: 'back', KeyQ: 'back', KeyE: 'fwd', Space: 'boost',
};

export function createInput(onAction) {
  const held = new Set(), touch = new Set();
  const actions = { KeyR: 'reset', KeyC: 'camera', KeyM: 'mute', Escape: 'menu', KeyP: 'menu' };
  addEventListener('keydown', (e) => {
    if (KEYS[e.code]) { held.add(e.code); if (!e.target.closest?.('button, select')) e.preventDefault(); }
    if (actions[e.code] && !e.repeat) onAction(actions[e.code]);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => { held.clear(); touch.clear(); });

  for (const el of document.querySelectorAll('[data-touch]')) {
    const name = el.dataset.touch;
    const on = (e) => { e.preventDefault(); touch.add(name); el.classList.add('on'); };
    const off = () => { touch.delete(name); el.classList.remove('on'); };
    el.addEventListener('pointerdown', on);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, off);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  let padButtons = [];
  return {
    read() {
      const has = (n) => touch.has(n) || [...held].some((k) => KEYS[k] === n);
      const state = {
        throttle: has('gas') ? 1 : 0,
        brake: has('brake') ? 1 : 0,
        steer: (has('right') ? 1 : 0) - (has('left') ? 1 : 0),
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
