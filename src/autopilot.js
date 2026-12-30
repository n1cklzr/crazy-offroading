// Follows the racing line. Used by the headless physics test.
import { clamp } from './noise.js';

export function autopilot(v, world, s, lateral = 0) {
  const look = 9 + Math.abs(v.speed) * 0.45;
  const { pos } = world.pointAt(s + look, lateral);
  const e = v.quat;
  const heading = Math.atan2(2 * (e.x * e.z + e.w * e.y), 1 - 2 * (e.x * e.x + e.y * e.y));
  let err = Math.atan2(pos.x - v.pos.x, pos.z - v.pos.z) - heading;
  err = Math.atan2(Math.sin(err), Math.cos(err));
  // slow enough for every corner coming up, given the distance left to brake in
  let target = v.spec.top;
  for (let d = 0; d < 45; d += 3) target = Math.min(target, Math.sqrt((v.spec.grip * 0.6) / Math.max(0.004, Math.abs(world.curveAt(s + d))) + 2 * 7 * d));
  return {
    steer: clamp(-err * 3, -1, 1) * (v.airTime > 0.05 ? 0.6 : 1), // a little in the air too, to line up the landing
    throttle: v.speed < target ? 1 : 0,
    brake: v.speed > target + 1.5 ? 0.7 : 0,
    lean: 0,
  };
}
