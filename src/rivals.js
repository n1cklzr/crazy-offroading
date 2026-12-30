// AI racers ride the racing line kinematically, with their own gravity for the jumps.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';
import { TRACK_WIDTH } from './world.js';
import { makeVehicle } from './models.js';

const NAMES = ['REAPER', 'MUDFOOT', 'KAT-5', 'DIESEL', 'ZIGGY'];
const COLORS = [0x111114, 0xe8e2d0, 0x0f766e, 0x7e22ce, 0xeab308];

export function createRivals(scene, world, spec) {
  return NAMES.map((name, i) => {
    const model = makeVehicle(spec, { color: COLORS[i], riderColor: COLORS[i] });
    scene.add(model.root);
    const rival = {
      name, model,
      skill: 0.86 + i * 0.045,
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(),
      wheels: (spec.kind === 'bike' ? [1, -1] : [1, 1, -1, -1]).map((z, n) => ({
        front: z > 0, contact: true, slip: 0.2, mud: 0, comp: spec.rest * 0.4, spin: 0,
        ground: new THREE.Vector3(), side: spec.kind === 'bike' ? 0 : (n % 2 ? 1 : -1),
      })),
      spec, bike: spec.kind === 'bike', steer: 0, lean: 0, whip: 0, wheelie: 0,
      s: 0, speed: 0, lateral: 0, total: 0, vy: 0, air: false, pitch: 0, finished: 0,
      reset() {
        const row = Math.floor(i / 2);
        this.total = -6 - row * 7 + 3;
        this.s = world.wrap(this.total);
        this.lateral = (i % 2 ? 1 : -1) * (spec.kind === 'bike' ? 3 : 4) + (row === 2 ? 3 : 0);
        this.line = this.lateral;
        this.speed = 0; this.vy = 0; this.air = false; this.finished = 0; this.whip = 0; this.lean = 0;
        this.step(0, false, 0);
        this.model.dirty(0);
      },
      step(dt, racing, playerTotal) {
        const here = world.pointAt(this.s, this.lateral);
        const a = world.pointAt(this.s + 6).tan, b = world.pointAt(this.s + 28).tan;
        const bend = Math.acos(clamp(a.dot(b), -1, 1));
        const turn = a.x * b.z - a.z * b.x;
        const mud = world.mudAt(here.pos.x, here.pos.z);
        const gap = clamp((playerTotal - this.total) / 80, -1, 1); // rubber band keeps the pack close
        let target = spec.top * 0.82 * this.skill * (1 - Math.min(0.45, bend * 0.5)) * (1 - mud * 0.25) * (1 + gap * 0.16);
        if (!racing) target = 0;
        if (!this.air) this.speed += clamp(target - this.speed, -16 * dt, (spec.drive / spec.mass) * 0.75 * dt);
        this.line = lerp(this.line, Math.sin(this.total * 0.021 + i * 1.7) * TRACK_WIDTH * 0.25, dt * 0.4);
        this.lateral = lerp(this.lateral, this.line, racing ? dt * 0.7 : 0);
        this.s = world.wrap(this.s + this.speed * dt);
        this.total += this.speed * dt;

        const next = world.pointAt(this.s, this.lateral);
        const ride = next.pos.y + spec.wheelR + spec.rest * 0.15;
        const prevY = this.air ? this.pos.y : (dt ? this.pos.y : ride);
        this.vy -= 14 * dt;
        let y = prevY + this.vy * dt;
        if (y <= ride || !dt) {
          if (this.air && this.vy < -5) this.landed = true;
          this.vy = dt ? clamp((ride - prevY) / dt, -8, 9) : 0;
          y = ride;
          this.air = false;
        } else if (y - ride > 0.25) this.air = true;
        else y = ride;
        this.pos.set(next.pos.x, y, next.pos.z);
        this.vel.set(next.tan.x * this.speed, this.vy, next.tan.z * this.speed);

        const yaw = Math.atan2(next.tan.x, next.tan.z);
        const ahead = world.pointAt(this.s + spec.base / 2, this.lateral).pos.y;
        const behind = world.pointAt(this.s - spec.base / 2, this.lateral).pos.y;
        const wantPitch = this.air ? Math.atan2(this.vy, Math.max(8, this.speed)) * 0.7 : Math.atan2(ahead - behind, spec.base);
        this.pitch = lerp(this.pitch, wantPitch, dt ? Math.min(1, dt * 8) : 1);
        this.quat.setFromEuler(new THREE.Euler(-this.pitch, yaw, 0, 'YXZ'));
        this.steer = clamp(turn * 0.5, -0.4, 0.4);
        this.lean = this.bike && !this.air ? clamp(-turn * this.speed * 0.045, -0.6, 0.6) : lerp(this.lean, 0, dt * 3);
        this.whip = lerp(this.whip, this.bike && this.air && i % 2 === 0 ? (turn > 0 ? 0.7 : -0.7) : 0, Math.min(1, dt * 4));
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        for (const w of this.wheels) {
          const lz = (w.front ? 1 : -1) * spec.base / 2, lx = w.side * spec.track / 2;
          w.ground.set(this.pos.x + cos * lx + sin * lz, next.pos.y, this.pos.z - sin * lx + cos * lz);
          w.contact = !this.air;
          w.mud = mud;
          w.slip = 0.1 + mud * 0.5;
          w.spin += (this.speed / spec.wheelR) * dt;
        }
      },
    };
    rival.reset();
    return rival;
  });
}
