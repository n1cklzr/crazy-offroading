// A rider that looks ahead, brakes for corners and has only the player's controls. Rides the rivals and the tests.
import { clamp } from './noise.js';

export function autopilot(v, world, s, { lateral = 0, push = 0.62 } = {}) {
  const pace = Math.max(2, v.speed), far = 5 + pace * 0.55, { pos } = world.pointAt(s + far, lateral);
  const dx = pos.x - v.pos.x, dz = pos.z - v.pos.z, way = Math.atan2(v.vel.x, v.vel.z), d = Math.hypot(dx, dz);
  let off = (v.speed > 2 ? way : v.heading) - Math.atan2(dx, dz);
  off = Math.atan2(Math.sin(off), Math.cos(off)); // + means the target is to the right
  const corner = (2 * Math.sin(off) * pace * pace) / Math.max(4, d), most = Math.min(8, (pace * pace) / 1.7);
  let target = v.spec.top * 1.2;
  for (let k = 0; k < 50; k += 3) {
    const at = world.pointAt(s + k).pos, hold = 9.81 * push * (1 - 0.4 * world.mudAt(at.x, at.z));
    target = Math.min(target, Math.sqrt(hold / Math.max(0.003, Math.abs(world.curveAt(s + k))) + 2 * 5 * k));
  }
  return { steer: clamp(corner / most, -1, 1), throttle: clamp((target - v.speed) * 0.6, 0, 1), brake: clamp((v.speed - target - 0.5) * 0.35, 0, 1), lean: 0 };
}

/** Like most people play: keys that are either down or up, pressed when the bike turns too little and let go when it
 * turns enough, everything seen and done a fifth of a second late. */
export function keyboardRider(late = 24) {
  const queue = [];
  let steer = 0, last = 0;
  return (v, world, s) => {
    const a = autopilot(v, world, s), lean = -v.lean, going = lean + clamp((lean - last) * 120, -2.5, 2.5) * 0.28;
    last = lean;
    const off = a.steer * 0.75 - going; // the lean the corner needs, against where the bike's lean is heading
    if (Math.abs(off) > 0.2) steer = Math.sign(off);
    else if (off * steer < 0.05) steer = 0;
    queue.push({ steer, throttle: a.throttle > 0.3 ? 1 : 0, brake: a.brake > 0.35 ? 1 : 0, lean: 0 });
    return queue.length > late ? queue.shift() : { steer: 0, throttle: 1, brake: 0, lean: 0 };
  };
}
