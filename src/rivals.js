// AI racers ride the racing line kinematically, with their own gravity for the jumps.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';
import { TRACK_WIDTH } from './world.js';
import { makeVehicle } from './models.js';
import { VEHICLES } from './specs.js';

const NAMES = ['REAPER', 'MUDFOOT', 'KAT-5', 'DIESEL', 'ZIGGY'];
const COLORS = [0x26262b, 0xb91c1c, 0x0f766e, 0x3b2a86, 0xd9dce0];
const KEYS = Object.keys(VEHICLES);

/** Five riders spread over the line-up, all sharing the pace of whatever the player rides (`spec.top`, set by the game). */
export function createRivals(scene, world) {
  return NAMES.map((name, i) => {
    const spec = { ...VEHICLES[KEYS[(i + 1) % KEYS.length]] };
    const model = makeVehicle(spec, { riderColor: COLORS[i], detailed: false });
    scene.add(model.root);
    const rival = {
      name, model,
      skill: 0.86 + i * 0.045,
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(),
      wheels: [1, -1].map((z) => ({
        front: z > 0, contact: true, slip: 0.2, mud: 0, comp: spec.rest * 0.5, spin: 0, ground: new THREE.Vector3(),
      })),
      spec, steer: 0, brake: 0, lean: 0, whip: 0, wheelie: 0,
      s: 0, speed: 0, lateral: 0, total: 0, vy: 0, air: false, pitch: 0, finished: 0,
      reset() {
        const row = Math.floor(i / 2);
        this.total = -6 - row * 7 + 3;
        this.s = world.wrap(this.total);
        this.lateral = row === 2 ? 4.4 : (i % 2 ? 1 : -1) * 2.7;
        this.line = this.lateral;
        this.speed = 0; this.vy = 0; this.air = false; this.finished = 0; this.whip = 0; this.lean = 0;
        this.step(0, false, 0);
        this.model.dirty(0);
      },
      step(dt, racing, playerTotal, playerSide = 0) {
        const here = world.pointAt(this.s, this.lateral);
        const a = world.pointAt(this.s + 6).tan, b = world.pointAt(this.s + 28).tan;
        const bend = Math.acos(clamp(a.dot(b), -1, 1));
        const turn = a.x * b.z - a.z * b.x;
        const mud = world.mudAt(here.pos.x, here.pos.z);
        const gap = clamp((playerTotal - this.total) / 80, -1, 1); // rubber band keeps the pack close
        let target = spec.top * 0.92 * this.skill * (1 - Math.min(0.45, bend * 0.5)) * (1 - mud * 0.25) * (1 + gap * 0.16);
        if (!racing) target = 0;
        this.line = lerp(this.line, Math.sin(this.total * 0.021 + i * 1.7) * TRACK_WIDTH * 0.25, dt * 0.4);
        // close behind or alongside the player: take the other side of the track instead of riding up their back
        const near = playerTotal - this.total, room = this.lateral - playerSide;
        if (racing && near > -4 && near < 12 && Math.abs(room) < 2.6) {
          const side = Math.abs(playerSide) > TRACK_WIDTH * 0.2 ? -Math.sign(playerSide) : Math.sign(room || 1);
          this.lateral += clamp(playerSide + side * 2.8 - this.lateral, -1, 1) * 3.2 * dt;
          this.line = this.lateral;
          if (near > 0 && near < 5) target = Math.min(target, this.speed - 1.5);
        } else this.lateral = lerp(this.lateral, this.line, racing ? dt * 0.7 : 0);
        this.lateral = clamp(this.lateral, -TRACK_WIDTH * 0.45, TRACK_WIDTH * 0.45);
        this.brake = racing && !this.air && this.speed > target + 0.6 ? 1 : 0;
        if (!this.air) this.speed += clamp(target - this.speed, -16 * dt, spec.pull * 0.75 * dt);
        this.s = world.wrap(this.s + this.speed * dt);
        this.total += this.speed * dt;

        const next = world.pointAt(this.s, this.lateral);
        const ride = next.pos.y + spec.wheelR;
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
        this.turnRate = world.curveAt(this.s) * this.speed;
        this.lean = lerp(this.lean, this.air ? 0 : clamp(-Math.atan(this.turnRate * this.speed / 14), -0.8, 0.8), Math.min(1, dt * 6));
        this.whip = lerp(this.whip, this.air && i % 2 === 0 ? (turn > 0 ? 0.7 : -0.7) : 0, Math.min(1, dt * 4));
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        for (const w of this.wheels) {
          const lz = (w.front ? 1 : -1) * spec.base / 2, gx = this.pos.x + sin * lz, gz = this.pos.z + cos * lz;
          const gy = world.heightAt(gx, gz);
          w.ground.set(gx, gy, gz);
          // each wheel follows the ground under it, and drops when the bike is flying
          const want = this.air ? 0.02 : clamp(gy + spec.wheelR - (this.pos.y + Math.sin(this.pitch) * lz) + spec.rest * 0.5, 0, spec.rest);
          w.comp = lerp(w.comp, want, dt ? Math.min(1, dt * 25) : 1);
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
