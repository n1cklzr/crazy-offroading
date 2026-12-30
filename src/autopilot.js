// Follows the racing line. Used by the headless physics test.
import { clamp } from './noise.js';

export function autopilot(v, world, s, lateral = 0) {
  const look = 9 + Math.abs(v.speed) * 0.45;
  const { pos } = world.pointAt(s + look, lateral);
  const e = v.quat;
  const heading = Math.atan2(2 * (e.x * e.z + e.w * e.y), 1 - 2 * (e.x * e.x + e.y * e.y));
  let err = Math.atan2(pos.x - v.pos.x, pos.z - v.pos.z) - heading;
  err = Math.atan2(Math.sin(err), Math.cos(err));
  const a = world.pointAt(s + 8).tan, b = world.pointAt(s + 30).tan;
  const bend = Math.acos(clamp(a.dot(b), -1, 1));
  const target = clamp(30 - bend * 22, 10, 30);
  return {
    steer: clamp(-err * 2.4, -1, 1) * (v.airTime > 0.05 ? 0.6 : 1), // a little in the air too, to line up the landing
    throttle: v.speed < target ? 1 : 0,
    brake: v.speed > target + 4 ? 0.7 : 0,
    lean: 0,
  };
}
