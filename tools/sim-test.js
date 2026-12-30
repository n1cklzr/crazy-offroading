// Headless checks of the riding itself. Run with `npm test`.
import { createWorld, TRACK_WIDTH } from '../src/world.js';
import { VEHICLES } from '../src/specs.js';
import { Vehicle, guideTo } from '../src/vehicle.js';
import { autopilot } from '../src/autopilot.js';

const dt = 1 / 120, near = (a) => Math.atan2(Math.sin(a), Math.cos(a)), deg = (a) => (a * 57.3).toFixed(0);
const heading = (v) => { const q = v.quat; return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); };
let failed = false;
const check = (ok, key, text) => { failed ||= !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} ${key.padEnd(6)} ${text}`); };

/** Rides one lap with `rider(v, world, s)` and counts what a player would notice. */
function lap(spec, rider) {
  const world = createWorld(), v = new Vehicle(spec, world);
  let presses = 0, held = 0, swing = 0;
  let s = 5, gone = 0, t = 0, off = 0, crashes = 0, plain = 0, air = 0, shake = 0, landings = 0, bounced = 0, sinceLand = 9, last = 0;
  v.reset(s);
  while (gone < world.length && t < 150 && crashes < 20) {
    const input = rider(v, world, s);
    v.step(dt, input);
    t += dt;
    if (Math.sign(input.steer) !== held && (held = Math.sign(input.steer))) presses++;
    swing += Math.abs(v.bankRate) * dt;
    const p = world.project(v.pos.x, v.pos.z, s);
    gone += world.delta(p.s, s);
    s = p.s;
    if (p.offset > TRACK_WIDTH * 0.62) off += dt;
    if (!world.JUMPS.some((j) => { const d = world.delta(s, j.at * world.length); return d > -14 && d < 55; })) {
      plain += dt;
      if (!v.grounded) air += dt;
      shake += (near(v.pitch - last) / dt) ** 2 * dt;
    }
    last = v.pitch;
    sinceLand += dt;
    for (const e of v.events) if (e.name === 'LAND') { landings++; if (sinceLand < 0.6 && e.impact > 0.3) bounced++; sinceLand = 0; }
    v.events.length = 0;
    if (v.crashed || p.offset > 24) { crashes++; v.reset(s); }
  }
  return { done: gone >= world.length && Number.isFinite(v.pos.x), t, off: off / t, crashes, air: air / plain, shake: Math.sqrt(shake / plain), landings, bounced, presses: presses / t, swing: swing / t };
}

/** Gas held all the way round, steering on or off, a fifth of a second behind: how most people play. */
function thumbs(help) {
  const queue = [];
  let steer = 0;
  return (v, world, s) => {
    // where the bike will cross the track a little way ahead, and how far that is from the middle
    const far = 7 + v.speed * 0.55, { pos, tan } = world.pointAt(s + far), way = v.course - v.turnRate * 0.27;
    const miss = (pos.x - v.pos.x - Math.sin(way) * far) * -tan.z + (pos.z - v.pos.z - Math.cos(way) * far) * tan.x;
    if (Math.abs(miss) > 1.6) steer = Math.sign(miss);
    else if (Math.abs(miss) < 0.5 || miss * steer < 0) steer = 0;
    queue.push(steer);
    return { throttle: 1, brake: 0, lean: 0, steer: queue.length > 22 ? queue.shift() : 0, guide: guideTo(v, world, s, help) };
  };
}

const flat = { ...createWorld(), heightAt: () => 0, rideAt: () => 0, normalAt: (x, z, out) => out.set(0, 1, 0), mudAt: () => 0, trackAt: () => 1, dig() {} };
for (const [key, spec] of Object.entries(VEHICLES)) {
  for (const [name, rider] of [['careful rider', autopilot], ['gas always on', thumbs(0.75)]]) {
    const r = lap(spec, rider);
    check(r.done && r.crashes === 0 && r.off < 0.03, key, `${name}: lap ${r.t.toFixed(1)}s, wipeouts ${r.crashes}, off track ${(r.off * 100).toFixed(0)}%`);
    if (rider !== autopilot) check(r.presses < 1.1 && r.swing < 1, key, `${name}: ${r.presses.toFixed(1)} steering presses a second, leans ${deg(r.swing)}°/s on average`);
    check(r.air < 0.06 && r.shake < 0.55 && r.bounced === 0, key, `${name}: off the ground ${(r.air * 100).toFixed(0)}% away from jumps, shake ${deg(r.shake)}°/s, ${r.landings} landings, ${r.bounced} bounced`);
  }

  const v = new Vehicle(spec, flat);
  const cruise = (pace) => { v.reset(0); for (let i = 0; i < 1200; i++) v.step(dt, { throttle: v.speed < pace ? 1 : 0 }); };
  for (const pace of [6, 14, 21]) {
    const hold = (steer) => ({ throttle: v.speed < pace ? 1 : 0, steer });
    // a tap is a nudge; a held turn starts at once, builds without a jerk, leans the right way and stops when let go
    cruise(pace);
    let from = heading(v);
    for (let i = 0; i < 100; i++) v.step(dt, hold(i < 12 ? 1 : 0));
    const tap = Math.abs(near(heading(v) - from));
    cruise(pace);
    const rates = [];
    let before = heading(v), jerk = 0;
    for (let i = 0; i < 96; i++) { v.step(dt, hold(1)); const h = heading(v); rates.push(near(before - h) / dt); before = h; jerk = Math.max(jerk, Math.abs(v.bankRate)); }
    const leanOk = v.lean < -0.1, rate = rates.at(-1), reply = rates.findIndex((r) => r > rate * 0.12) * dt, full = rates.findIndex((r) => r > rate * 0.85) * dt;
    for (let i = 0; i < 72; i++) { v.step(dt, hold(0)); before = heading(v); }
    v.step(dt, hold(0));
    const left = Math.abs(near(heading(v) - before)) / dt;
    check(tap < 0.2 && leanOk && reply > 0 && reply < 0.1 && full > 0.25 && full < 0.7 && rate > 0.4 && jerk < 4 && left < 0.12, key,
      `${(pace * 3.6).toFixed(0)} km/h: tap ${deg(tap)}°, starts in ${(reply * 1000).toFixed(0)}ms, full in ${(full * 1000).toFixed(0)}ms at ${deg(rate)}°/s, ${deg(left)}°/s left after letting go`);
  }

  // slides hold an angle and come back
  for (const [name, extra] of [['brake slide', { brake: 1, throttle: 0 }], ['boost slide', { boost: true, throttle: 1 }]]) {
    cruise(20);
    let widest = 0;
    for (let i = 0; i < 100; i++) { v.step(dt, { ...extra, steer: 1 }); widest = Math.max(widest, Math.abs(v.slide)); }
    for (let i = 0; i < 60; i++) v.step(dt, { throttle: 1 });
    check(widest > 0.2 && widest < 0.7 && Math.abs(v.slide) < 0.05 && !v.crashed, key, `${name}: ${deg(widest)}° at most, ${deg(Math.abs(v.slide))}° half a second after letting go`);
  }

  // wheelie, and a backflip off a big jump that lands
  cruise(5);
  let wheelie = 0;
  for (let i = 0; i < 480; i++) { v.step(dt, { throttle: 0.8, lean: 1 }); wheelie = Math.max(wheelie, v.wheelie); }
  check(wheelie > 2 && !v.crashed, key, `wheelie held ${wheelie.toFixed(1)}s`);
  cruise(20);
  v.pos.y += 0.5; v.climb = 11; v.events.length = 0;
  for (let i = 0; i < 300; i++) v.step(dt, { throttle: 1, lean: v.airTime > 0 && v.spinAccum < 4.4 ? 1 : 0 });
  check(!v.crashed && v.events.some((e) => e.name === 'BACKFLIP'), key, `backflip lands: ${v.events.map((e) => e.name).join(', ')}`);
}
process.exit(failed ? 1 : 0);
