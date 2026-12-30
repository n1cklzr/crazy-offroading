// Headless checks of the riding. Run with `npm test`; `npm test -- light` tries one bike.
import * as THREE from 'three';
import { createWorld, TRACK_WIDTH } from '../src/world.js';
import { VEHICLES } from '../src/specs.js';
import { G, Vehicle } from '../src/vehicle.js';
import { autopilot, keyboardRider } from '../src/autopilot.js';

const dt = 1 / 120, near = (a) => Math.atan2(Math.sin(a), Math.cos(a)), deg = (a) => (a * 57.3).toFixed(1);
let failed = false;
const check = (ok, key, text) => { failed ||= !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} ${key.padEnd(6)} ${text}`); };
const only = process.argv[2];

const flat = {
  ...createWorld(), heightAt: () => 0, rideAt: () => 0, mudAt: () => 0, trackAt: () => 1, dig() {},
  groundAt: (x, z, out) => Object.assign(out, { y: 0, nx: 0, ny: 1, nz: 0 }),
};

function lap(spec, rider) {
  const world = createWorld(), v = new Vehicle(spec, world);
  let s = 5, gone = 0, t = 0, off = 0, falls = 0;
  v.reset(s);
  while (gone < world.length && t < 180 && falls < 12) {
    v.step(dt, rider(v, world, s));
    t += dt;
    const p = world.project(v.pos.x, v.pos.z, s);
    gone += world.delta(p.s, s);
    s = p.s;
    if (p.offset > TRACK_WIDTH * 0.62) off += dt;
    if (v.crashed) { falls++; v.reset(s); t += 2; }
    v.events.length = 0;
  }
  return { done: gone >= world.length, t, off: off / t, falls };
}

for (const [key, spec] of Object.entries(VEHICLES)) {
  if (only && only !== key) continue;
  const v = new Vehicle(spec, flat);
  const run = (seconds, input, each) => { for (let i = 0; i < seconds * 120 && !v.crashed; i++) { v.step(dt, typeof input === 'function' ? input(i / 120) : input); each?.(i / 120); } };
  const cruise = (kmh) => { v.reset(0); run(9, () => ({ throttle: v.speed < kmh / 3.6 ? 0.7 : 0 })); };

  // ---- it never turns by itself ----
  for (const help of [1, 0]) {
    const real = new Vehicle(spec, createWorld()), at = new THREE.Vector3();
    real.reset(real.world.wrap(-13));
    at.copy(real.pos);
    const from = real.heading;
    let worst = 0;
    for (let i = 0; i < 120 * 6; i++) { real.step(dt, { parked: true, help }); worst = Math.max(worst, Math.abs(near(real.heading - from))); }
    check(worst < 0.002 && real.pos.distanceTo(at) < 0.02, key, `6 s on the start line, help ${help}: turned ${deg(worst)}°, moved ${(real.pos.distanceTo(at) * 100).toFixed(1)} cm`);
  }
  for (const kmh of [12, 35, 55]) {
    cruise(kmh);
    const from = v.course;
    let worst = 0;
    run(4, () => ({ throttle: v.speed < kmh / 3.6 ? 0.5 : 0 }), () => (worst = Math.max(worst, Math.abs(near(v.course - from)), Math.abs(near(v.heading - from)))));
    check(worst < 0.005 && !v.crashed, key, `4 s hands off at ${kmh} km/h: turned ${deg(worst)}° at most`);
  }

  {
    // hands off for a second and a half from 60 places round the real track: only the slope under the wheels may move it
    const world = createWorld();
    let most = 0, usual = 0, creep = 0, down = 0;
    for (let n = 0; n < 60; n++) {
      const s = ((n + 0.5) / 60) * world.length, b = new Vehicle(spec, world), at = new THREE.Vector3();
      b.reset(s);
      for (let i = 0; i < 60; i++) b.step(dt, { parked: true });
      at.copy(b.pos);
      for (let i = 0; i < 180; i++) b.step(dt, {});
      creep = Math.max(creep, at.distanceTo(b.pos));
      b.vel.addScaledVector(world.pointAt(s).tan, 13);
      for (const w of b.wheels) w.rate = 13 / spec.wheelR;
      const from = b.heading;
      let turned = 0;
      for (let i = 0; i < 180; i++) { b.step(dt, { throttle: b.speed < 13 ? 0.6 : 0 }); turned = Math.max(turned, Math.abs(near(b.heading - from))); }
      most = Math.max(most, turned); usual += turned / 60; down += b.crashed;
    }
    check(!down && usual < 0.02 && most < 0.1 && creep < 0.1, key, `hands off from 60 places round the track: turned ${deg(usual)}° on average, ${deg(most)}° on the steepest bank; stopped, it creeps ${(creep * 100).toFixed(0)} cm at most`);
  }

  // ---- in the air only gravity, momentum and the rider's weight ----
  for (const [name, input] of [['hands off', {}], ['steering held', { steer: 1 }], ['steering held, no help', { steer: 1, help: 0 }], ['gas and lean back', { throttle: 1, lean: 1 }]]) {
    cruise(50);
    v.centre.y += 1; v.pos.y += 1; v.vel.y = 6.5;
    run(0.03, {});
    const p = v.centre.clone(), u = v.vel.clone(), from = v.heading;
    let t = 0, bend = 0, rate = 0, last = v.heading;
    while (!v.grounded && t < 3) {
      v.step(dt, input);
      if (v.grounded) break;
      t += dt;
      u.multiplyScalar(1 - (0.4 * u.length() * dt) / v.M); u.y -= G * dt;
      p.addScaledVector(u, dt);
      bend = Math.max(bend, p.distanceTo(v.centre));
      rate = Math.max(rate, Math.abs(near(v.heading - last)) / dt); last = v.heading;
    }
    check(t > 1 && bend < 0.12 && rate < 2.2 && Math.abs(near(v.heading - from)) < 0.7, key, `${t.toFixed(1)} s in the air, ${name}: ${(bend * 100).toFixed(0)} cm off a thrown stone's path, turned ${deg(near(v.heading - from))}°, never faster than ${deg(rate)}°/s`);
  }
  {
    // off the first jump at 60 km/h with the steering held from a third of a second before the lip: the most sideways it gets
    const world = createWorld(), from = 0.055 * world.length;
    const jump = (press) => {
      const b = new Vehicle(spec, world);
      b.reset(from);
      for (let i = 0; i < 60; i++) b.step(dt, { parked: true });
      b.vel.addScaledVector(world.pointAt(from).tan, 60 / 3.6);
      for (const w of b.wheels) w.rate = 60 / 3.6 / spec.wheelR;
      let lip = 0, rate = 0, way = b.heading, start = 0, most = 0;
      for (let i = 1; i < 360 && !b.crashed; i++) {
        b.step(dt, { throttle: 1, steer: i / 120 > press && !(lip && b.grounded) ? 1 : 0 });
        const turn = Math.abs(near(b.heading - way)) / dt;
        way = b.heading;
        if (!lip && b.airTime > 0.05) { lip = i / 120; start = way; }
        if (lip && !b.grounded && i / 120 < lip + 1) { rate = Math.max(rate, turn); most = Math.max(most, Math.abs(near(way - start))); }
      }
      return { lip, rate, most, down: b.crashed };
    };
    const r = jump(jump(9).lip - 0.35);
    check(!r.down && r.rate < 0.8 && r.most > 0.1 && r.most < 0.6, key, `thrown sideways off a real jump: whips ${deg(r.most)}°, never faster than ${deg(r.rate)}°/s, and lands it`);
  }
  {
    // with the help off nothing outside the bike may change its spin
    cruise(50);
    v.centre.y += 3; v.pos.y += 3; v.vel.y = 6;
    run(0.1, { help: 0 });
    const L = v.L.clone();
    run(0.9, (t) => ({ help: 0, throttle: t < 0.4 ? 1 : 0, brake: t > 0.6 ? 1 : 0, steer: Math.sin(t * 9), lean: Math.cos(t * 7) }));
    check(!v.grounded && L.distanceTo(v.L) < 1e-6, key, `raw: gas, brakes, steering and body in the air change the angular momentum by ${L.distanceTo(v.L).toExponential(1)}`);
  }
  {
    cruise(45);
    const energy = () => 0.5 * v.M * v.vel.lengthSq() + v.M * G * v.centre.y;
    let before = energy(), gain = 0;
    run(2, { steer: 0.5, help: 0 }, () => { const e = energy(); gain = Math.max(gain, e - before); before = Math.min(before, e); });
    check(gain < v.M * 0.5, key, `raw: rolling through a corner without gas gains no energy (${gain.toFixed(0)} J of ${before.toFixed(0)})`);
  }

  // ---- turning: leans the right way, promptly, and stops when let go ----
  for (const kmh of [20, 40, 60]) {
    if (kmh / 3.6 > spec.top * 0.95) continue;
    const gas = () => (v.speed < kmh / 3.6 ? 0.6 : 0);
    cruise(kmh);
    let from = v.heading, wrong = 0, ten = 0;
    run(1.2, () => ({ throttle: gas(), steer: 1 }), (t) => { const d = near(from - v.heading); wrong = Math.max(wrong, -d); if (!ten && d > 0.17) ten = t; });
    const lean = -v.lean;
    run(1.1, () => ({ throttle: gas() }));
    const left = Math.abs(v.turnRate), up = Math.abs(v.lean);
    cruise(kmh);
    from = v.heading;
    run(1.2, (t) => ({ throttle: gas(), steer: t < 0.1 ? 1 : 0 }));
    const tap = near(from - v.heading);
    check(!v.crashed && lean > 0.4 && lean < 0.95 && wrong < 0.03 && ten > 0.1 && ten < 0.8 && left < 0.12 && up < 0.12 && tap > 0 && tap < 0.12, key,
      `${kmh} km/h: leans ${deg(lean)}°, 10° round after ${ten.toFixed(2)} s, ${deg(wrong)}° the wrong way first, ${deg(left)}°/s a second after letting go, a tap is ${deg(tap)}°`);
  }

  {
    // full gas with the bars turned from a standstill: the easiest way to spin a bike on the spot
    v.reset(0);
    let spin = 0;
    run(3, (t) => ({ throttle: 1, steer: t < 1.8 ? 1 : -1 }), () => (spin = Math.max(spin, Math.abs(v.turnRate))));
    check(!v.crashed && v.speed > 2 && spin < 3.6, key, `pulling away with steering held, then the other way: no spin, ${deg(spin)}°/s at most`);
  }

  // ---- wheelies ----
  cruise(15);
  let top = 0;
  run(4, { throttle: 1, lean: 1 }, () => (top = Math.max(top, v.pitch)));
  check(v.crashed && top > 1.0, key, `gas and weight back held: the front goes to ${deg(top)}° and over it goes`);
  cruise(20);
  let held = 0;
  run(8, () => { const high = v.pitch - 0.62 - v.w.x * 0.32; return { throttle: high < 0 ? 1 : 0, brake: high > 0.1 ? 1 : 0, lean: 0.6 }; }, () => (held = Math.max(held, v.wheelie)));
  check(held > 4 && !v.crashed, key, `tapping gas and brake at the right moments holds it for ${held.toFixed(1)} s`);
  cruise(15);
  run(3, () => (v.pitch > 0.7 || v.saved ? ((v.saved = true), { rear: 1 }) : { throttle: 1, lean: 1 }));
  check(v.saved && !v.crashed && v.wheels[0].contact, key, 'a dab of rear brake at 40° brings the front back down');

  // ---- slides ----
  cruise(45);
  let widest = 0;
  run(0.8, (t) => ({ steer: 1, rear: t > 0.25 ? 1 : 0 }), () => (widest = Math.max(widest, Math.abs(v.slide))));
  run(1.2, { throttle: 1 });
  check(widest > 0.18 && widest < 1 && Math.abs(v.slide) < 0.08 && !v.crashed, key, `rear brake in a corner: slides out to ${deg(widest)}° and comes back`);

  // ---- whole laps with nothing but the player's controls ----
  for (const [name, rider, most, wide] of [['careful rider', autopilot, 0, 0.03], ['on-off keys, 0.2 s late', keyboardRider(), 3, 1]]) {
    const r = lap(spec, rider);
    check(r.done && r.falls <= most && r.off <= wide, key, `${name}: lap ${r.t.toFixed(1)} s, ${r.falls} falls, off the track ${(r.off * 100).toFixed(0)}%`);
  }
}
process.exit(failed ? 1 : 0);
