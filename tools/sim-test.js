// Headless check: every bike must finish a lap without NaNs or excessive wipeouts.
import { createWorld } from '../src/world.js';
import { VEHICLES } from '../src/specs.js';
import * as THREE from 'three';
import { Vehicle, guideTo } from '../src/vehicle.js';
import { autopilot } from '../src/autopilot.js';

const rightOf = (v) => new THREE.Vector3(-1, 0, 0).applyQuaternion(v.quat);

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
  {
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
// The handling itself: full bar at any speed must turn the bike without spinning it or stopping it dead.
{
  const flat = { ...createWorld(), heightAt: () => 0, normalAt: (x, z, out) => out.set(0, 1, 0), mudAt: () => 0, dig() {} };
  const dt = 1 / 120;
  for (const [key, spec] of Object.entries(VEHICLES)) {
    for (const [name, extra] of [['turn', {}], ['brake slide', { brake: 1, throttle: 0 }], ['boost slide', { boost: true, throttle: 1 }]]) {
      let worst = 0, slowest = 1e9;
      for (const pace of [8, 14, 20, 26]) {
        const v = new Vehicle(spec, flat);
        const hold = () => ({ throttle: v.speed < pace ? 1 : 0, brake: 0, steer: 0, lean: 0 });
        for (let i = 0; i < 1200; i++) v.step(dt, hold());
        let turned = 0;
        for (let i = 0; i < 90; i++) {
          v.step(dt, { ...hold(), ...extra, steer: 1 });
          turned -= v.ang.y * dt;
          if (v.speed > 3) worst = Math.max(worst, Math.abs(Math.atan2(v.vel.dot(rightOf(v)), v.speed)));
        }
        slowest = Math.min(slowest, turned / 0.75);
        if (v.crashed || v.lean > -0.05) worst = 9; // right turn, so it must bank right
      }
      const good = worst < 0.75 && slowest > 0.4;
      failed ||= !good;
      console.log(`${good ? 'ok  ' : 'FAIL'} ${key.padEnd(8)} ${name}: ${(worst * 57.3).toFixed(0)}° slide at most, turns at least ${(slowest * 57.3).toFixed(0)}°/s`);
    }
  }
}

// A clumsy rider: on/off steering, slow reactions, brakes late. Must stay on the track most of the time.
for (const [key, spec] of Object.entries(VEHICLES)) {
  const world = createWorld(), v = new Vehicle(spec, world), dt = 1 / 120, queue = [];
  let s = 5, travelled = 0, crashes = 0, t = 0, off = 0;
  v.reset(s);
  while (travelled < world.length && t < 150) {
    const a = autopilot(v, world, s);
    queue.push({ steer: Math.abs(a.steer) > 0.3 ? Math.sign(a.steer) : 0, brake: a.brake ? 1 : 0, throttle: a.brake ? 0 : 1, lean: 0 });
    const input = { ...(queue.length > 24 ? queue.shift() : queue[0]) }; // a fifth of a second behind
    input.guide = guideTo(v, world, s);
    v.step(dt, input);
    t += dt;
    const p = world.project(v.pos.x, v.pos.z, s);
    travelled += world.delta(p.s, s);
    s = p.s;
    if (p.offset > 9) off += dt;
    if (process.env.DEBUG && v.crashed) console.log(key, v.events.find((e) => e.crash)?.why, 'at', (s / world.length).toFixed(3));
    v.events.length = 0;
    if (v.crashed || p.offset > 24) { crashes++; v.reset(s); if (crashes > 20) break; }
  }
  const good = travelled >= world.length && crashes <= 1 && off / t < 0.12;
  failed ||= !good;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${key.padEnd(8)} clumsy rider: lap ${t.toFixed(1)}s, wipeouts ${crashes}, off track ${((off / t) * 100).toFixed(0)}% of the time`);
}
process.exit(failed ? 1 : 0);
