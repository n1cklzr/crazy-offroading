// Headless check: every vehicle must finish a lap without NaNs or excessive wipeouts.
import { createWorld } from '../src/world.js';
import { VEHICLES } from '../src/specs.js';
import { Vehicle } from '../src/vehicle.js';
import { autopilot } from '../src/autopilot.js';

let failed = false;
for (const [key, spec] of Object.entries(VEHICLES)) {
  const world = createWorld();
  const v = new Vehicle(spec, world);
  let s = 5, travelled = 0, crashes = 0, t = 0, top = 0, airs = 0;
  v.reset(s);
  const dt = 1 / 120;
  while (travelled < world.length && t < 200) {
    v.step(dt, autopilot(v, world, s));
    t += dt;
    const p = world.project(v.pos.x, v.pos.z, s);
    travelled += world.delta(p.s, s);
    s = p.s;
    top = Math.max(top, v.speed);
    airs += v.events.filter((e) => e.name === 'LAND').length;
    if (process.env.DEBUG && v.crashed) console.log(key, v.events.find((e) => e.crash)?.why, 'at', (s / world.length).toFixed(3), 'speed', v.speed.toFixed(1));
    v.events.length = 0;
    if (v.crashed || p.offset > 20) { crashes++; v.reset(s); if (crashes > 20) break; }
  }
  const ok = travelled >= world.length && Number.isFinite(v.pos.x) && crashes <= 3;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${key.padEnd(8)} lap ${t.toFixed(1)}s of ${world.length.toFixed(0)}m, top ${(top * 3.6).toFixed(0)} km/h, jumps ${airs}, wipeouts ${crashes}, ${((travelled / world.length) * 100).toFixed(0)}%`);

  // bikes must be able to hold a wheelie
  if (v.bike) {
    v.reset(5);
    let best = 0;
    for (let i = 0; i < 120 * 5; i++) {
      v.step(dt, { throttle: i > 60 ? 0.8 : 0, lean: i > 90 ? 1 : 0 });
      best = Math.max(best, v.wheelie);
      if (v.crashed) break;
    }
    const w = best > 2;
    failed ||= !w;
    console.log(`${w ? 'ok  ' : 'FAIL'} ${key.padEnd(8)} wheelie held ${best.toFixed(1)}s`);
  }
}
process.exit(failed ? 1 : 0);
