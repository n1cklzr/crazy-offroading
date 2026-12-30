// Raycast-suspension rigid body used by trucks and bikes. Forward is +Z, up is +Y.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';

const G = 14; // heavier than real gravity so jumps feel weighty rather than floaty
const V = () => new THREE.Vector3();
const up = V(), fwd = V(), right = V(), force = V(), torque = V();
const r = V(), pv = V(), n = V(), wf = V(), wr = V(), f = V(), tmp = V();
const q = new THREE.Quaternion(), qi = new THREE.Quaternion();

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec;
    this.world = world;
    this.bike = spec.kind === 'bike';
    this.pos = V();
    this.quat = new THREE.Quaternion();
    this.vel = V();
    this.ang = V(); // world-space angular velocity
    const [w, h, l] = this.bike ? [0.7, 1.3, spec.base * 1.25] : [spec.track, spec.size[1] * 2, spec.base * 1.25];
    this.inertia = V().set(h * h + l * l, w * w + l * l, w * w + h * h).multiplyScalar(spec.mass / 12);
    const hz = spec.base / 2, hx = spec.track / 2;
    this.wheels = (this.bike ? [[0, hz], [0, -hz]] : [[-hx, hz], [hx, hz], [-hx, -hz], [hx, -hz]])
      .map(([x, z]) => ({
        local: new THREE.Vector3(x, 0, z), front: z > 0, comp: 0, contact: false,
        spin: 0, slip: 0, mud: 0, pos: V(), ground: V(),
      }));
    this.reset(0);
  }

  reset(s, lateral = 0) {
    const { pos, tan } = this.world.pointAt(s, lateral);
    this.pos.copy(pos);
    this.pos.y += this.spec.wheelR + this.spec.rest * 0.8;
    this.quat.setFromAxisAngle(tmp.set(0, 1, 0), Math.atan2(tan.x, tan.z));
    this.vel.set(0, 0, 0);
    this.ang.set(0, 0, 0);
    this.steer = 0;
    this.lean = 0;       // visual bank of a bike
    this.airTime = 0;
    this.wheelie = 0;    // seconds on the back wheel
    this.spinAccum = 0;  // air rotation, for flips
    this.whip = 0;       // bike yawed/rolled sideways in the air
    this.peakWhip = 0;
    this.crashed = false;
    this.boost = 1;
    this.events = [];
  }

  get speed() { return this.vel.dot(tmp.set(0, 0, 1).applyQuaternion(this.quat)); }
  get grounded() { return this.wheels.some((w) => w.contact); }

  step(dt, input) {
    const s = this.spec, world = this.world;
    up.set(0, 1, 0).applyQuaternion(this.quat);
    fwd.set(0, 0, 1).applyQuaternion(this.quat);
    right.crossVectors(fwd, up); // driver's right
    force.set(0, -G * s.mass, 0);
    torque.set(0, 0, 0);

    const speed = this.vel.dot(fwd);
    const steerMax = s.steer / (1 + Math.abs(speed) * (this.bike ? 0.09 : 0.045));
    this.steer = lerp(this.steer, (input.steer || 0) * steerMax, 1 - Math.exp(-dt * 9));
    const boosting = input.boost && this.boost > 0.02 && input.throttle > 0;
    this.boost = clamp(this.boost + (boosting ? -0.35 : 0.08) * dt, 0, 1);

    const wasAir = this.airTime;
    const wheelLoad = s.mass / this.wheels.length;
    let contacts = 0, rearContact = false, frontContact = false;

    for (const w of this.wheels) {
      // mount point sits `rest` above the unloaded wheel centre
      r.copy(w.local).applyQuaternion(this.quat);
      tmp.copy(this.pos).add(r); // unloaded-travel wheel centre
      const gh = world.heightAt(tmp.x, tmp.z);
      world.normalAt(tmp.x, tmp.z, n);
      const reach = s.wheelR + s.rest * 0.5;
      const gap = (tmp.y - gh) * n.y;
      const comp = up.y > 0.25 ? clamp(reach - gap, 0, s.rest * 1.5) : 0;
      w.contact = comp > 0;
      w.comp = comp;
      w.pos.copy(tmp).addScaledVector(up, comp - s.rest * 0.5);
      w.ground.set(tmp.x, gh, tmp.z);
      if (!w.contact) { w.slip *= 0.95; w.spin += ((input.throttle > 0 ? s.top : speed) / s.wheelR) * dt; continue; }
      contacts++;
      if (w.front) frontContact = true; else rearContact = true;

      r.copy(w.ground).sub(this.pos);
      pv.crossVectors(this.ang, r).add(this.vel);
      const vn = pv.dot(n);
      let load = s.spring * comp - s.damper * vn;
      if (comp > s.rest) load += s.spring * 4 * (comp - s.rest); // bump stop
      load = clamp(load, 0, s.mass * G * 2.5);
      force.addScaledVector(n, load);
      torque.add(tmp.crossVectors(r, f.copy(n).multiplyScalar(load)));

      const mud = world.mudAt(w.ground.x, w.ground.z);
      w.mud = mud;
      const angle = w.front ? this.steer : 0;
      wf.copy(fwd).applyAxisAngle(up, -angle);
      wf.addScaledVector(n, -wf.dot(n)).normalize();
      wr.crossVectors(wf, n);

      const vLong = pv.dot(wf), vLat = pv.dot(wr);
      const mudGrip = 1 - mud * (this.bike ? 0.45 : s.wheelR > 0.8 ? 0.2 : 0.35);
      const maxF = s.grip * mudGrip * Math.max(load, wheelLoad * 4);

      let drive = 0;
      const driven = this.bike ? !w.front : true;
      const share = this.bike ? 1 : 0.25;
      if (driven && input.throttle > 0) {
        const curve = clamp(1 - Math.max(0, speed) / (s.top * (boosting ? 1.25 : 1)), 0, 1);
        drive = s.drive * share * input.throttle * Math.min(1, curve * 1.8) * (boosting ? 1.45 : 1);
        if (s.sound === 'twostroke') drive *= 0.75 + 0.45 * clamp((speed - 5) / 8, 0, 1); // powerband
      }
      if (input.brake > 0) {
        if (speed > 1) drive -= s.mass * 9 * share * input.brake * (this.bike ? (w.front ? 0.5 : 0.5) : 1);
        else if (driven && speed > -9 && !input.parked) drive -= s.drive * 0.45 * share * input.brake;
      }
      // rolling resistance, much heavier in mud
      drive -= vLong * s.mass * (0.012 + mud * (s.wheelR > 0.8 ? 0.06 : 0.14)) * share;
      if ((input.parked || (!input.throttle && !input.brake)) && Math.abs(vLong) < 4) drive -= vLong * s.mass * share * (input.parked ? 10 : 2);

      const slipLat = -vLat * s.mass * (this.bike ? 0.5 : 0.25) * 9;
      let lat = clamp(slipLat, -maxF, maxF);
      let long = clamp(drive, -maxF, maxF);
      const total = Math.hypot(lat, long);
      if (total > maxF) { lat *= maxF / total; long *= maxF / total; }
      w.slip = clamp(Math.abs(vLat) / 6 + (driven && input.throttle > 0 ? mud * 0.8 + Math.max(0, 1 - Math.abs(speed) / 9) * 0.7 : 0), 0, 1);
      w.spin += (vLong / s.wheelR + (driven ? w.slip * input.throttle * 18 : 0)) * dt;

      f.copy(wf).multiplyScalar(long).addScaledVector(wr, lat);
      force.add(f);
      // apply tyre force near the centre of mass height to limit body roll and pitch
      r.addScaledVector(up, -r.dot(up) * (this.bike ? 0.75 : 0.6));
      torque.add(tmp.crossVectors(r, f));

      const speedAbs = pv.length();
      if (speedAbs > 1.5) world.dig(w.ground.x, w.ground.z, dt * (this.bike ? 0.5 : 1.1) * (0.4 + w.slip));
    }

    // air drag
    force.addScaledVector(this.vel, -this.vel.length() * (this.bike ? 0.12 : 0.9));

    this.airTime = contacts ? 0 : this.airTime + dt;

    // angular velocity in body axes: x = pitch (+ nose down), y = yaw (+ left), z = roll
    qi.copy(this.quat).invert();
    const w = tmp.copy(this.ang).applyQuaternion(qi);
    const t = torque.applyQuaternion(qi);
    w.x += (t.x / this.inertia.x) * dt;
    w.y += (t.y / this.inertia.y) * dt;
    w.z += (t.z / this.inertia.z) * dt;

    const pitch = Math.asin(clamp(fwd.y, -1, 1)); // + nose up
    const roll = Math.atan2(-right.y, up.y);      // + right side down
    const lean = input.lean || 0;                 // +1 = lean back

    if (contacts) {
      w.y *= Math.exp(-dt * (this.bike ? 2.5 : 1.6));
      if (this.bike) {
        // rider balance: roll is held upright, pitch is where the skill is
        w.z += (-roll * 40 - w.z * 10) * dt;
        if (lean > 0 && rearContact && input.throttle > 0) {
          // the rider holds the balance point: servo the pitch rate towards it
          const rate = clamp((0.82 - pitch) * 4.5, -2.5, 3);
          w.x = lerp(w.x, -rate, (1 - Math.exp(-dt * 45)) * lean);
        } else {
          if (lean < 0) w.x += 4 * dt;
          if (rearContact && !frontContact) w.x += 5 * dt;
          w.x *= Math.exp(-dt * 1.5);
        }
      } else {
        w.z += -roll * 3 * dt;
        w.x *= Math.exp(-dt * 0.8);
        w.z *= Math.exp(-dt * 1.2);
        w.x -= lean * 0.6 * dt;
      }
    } else {
      // air control
      w.x += -lean * (this.bike ? 4.2 : 1.8) * dt;
      w.x *= Math.exp(-dt * (lean ? 0.6 : 2.2));
      w.y *= Math.exp(-dt * 3);
      if (!lean) {
        // settle the nose onto the flight path so a clean release lands clean
        const flight = clamp(Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z)), -0.5, 0.5);
        w.x += (pitch - flight) * 3 * dt * (up.y > 0.4 ? 1 : 0);
      }
      w.z += (-roll * 5 - w.z * 3) * dt * (up.y > 0 ? 1 : 0);
      if (!this.bike) w.y += -(input.steer || 0) * 1.2 * dt;
    }

    // whip: the bike is thrown sideways under the rider and pulled back on release
    const whipTarget = this.bike && !contacts && this.airTime > 0.12 ? (input.steer || 0) : 0;
    this.whip = lerp(this.whip, whipTarget, 1 - Math.exp(-dt * (whipTarget ? 4.5 : 7)));
    this.peakWhip = Math.max(this.peakWhip, Math.abs(this.whip));

    this.ang.copy(w).applyQuaternion(this.quat);
    this.vel.addScaledVector(force, dt / s.mass);
    this.pos.addScaledVector(this.vel, dt);
    const len = this.ang.length();
    if (len > 1e-6) this.quat.premultiply(q.setFromAxisAngle(tmp.copy(this.ang).divideScalar(len), len * dt)).normalize();

    // never sink through the ground
    const gy = world.heightAt(this.pos.x, this.pos.z) + s.wheelR * 0.5;
    if (this.pos.y < gy) { this.pos.y = gy; if (this.vel.y < 0) this.vel.y = 0; }

    const targetLean = this.bike && contacts ? clamp(Math.atan((speed * w.y) / G), -0.75, 0.75) : 0;
    this.lean = lerp(this.lean, targetLean, 1 - Math.exp(-dt * 8));

    this.score(dt, contacts, rearContact, frontContact, wasAir, pitch);
  }

  score(dt, contacts, rear, front, wasAir, pitch) {
    if (!contacts) this.spinAccum += tmp.copy(this.ang).dot(right) * dt; // + = nose up (backflip)

    if (contacts && wasAir > 0.25) {
      // touchdown
      up.set(0, 1, 0).applyQuaternion(this.quat);
      fwd.set(0, 0, 1).applyQuaternion(this.quat);
      const g = this.world.normalAt(this.pos.x, this.pos.z, n);
      const hv = Math.hypot(this.vel.x, this.vel.z);
      const facing = hv > 6 ? (fwd.x * this.vel.x + fwd.z * this.vel.z) / (hv * (Math.hypot(fwd.x, fwd.z) || 1)) : 1;
      if (up.dot(g) < 0.5 || Math.abs(this.whip) > 0.7 || facing < 0.45)
        this.crash(up.dot(g) < 0.5 ? 'bad angle' : facing < 0.45 ? 'sideways' : 'whip');
      else {
        const flips = Math.round(Math.abs(this.spinAccum) / (Math.PI * 2));
        if (flips) this.events.push({ name: (flips > 1 ? 'DOUBLE ' : '') + (this.spinAccum > 0 ? 'BACKFLIP' : 'FRONTFLIP'), points: 2000 * flips });
        if (this.peakWhip > 0.6) this.events.push({ name: 'WHIP', points: Math.round(400 * this.peakWhip + wasAir * 200) });
        if (wasAir > 0.8) this.events.push({ name: `AIR ${wasAir.toFixed(1)}s`, points: Math.round(wasAir * 250) });
        this.events.push({ name: 'LAND', points: 0, impact: wasAir });
      }
      this.spinAccum = 0;
      this.peakWhip = 0;
    }

    if (this.bike && rear && !front && pitch > 0.3) this.wheelie += dt;
    else if (front || !contacts) {
      if (this.wheelie > 1) this.events.push({ name: `WHEELIE ${this.wheelie.toFixed(1)}s`, points: Math.round(this.wheelie * 150) });
      this.wheelie = 0;
    }

    up.set(0, 1, 0).applyQuaternion(this.quat);
    const ground = this.pos.y - this.world.heightAt(this.pos.x, this.pos.z);
    const loopedOut = this.bike && rear && pitch > 1.35;
    const upsideDown = up.y < 0.15 && ground < this.spec.wheelR + 1.2;
    if (loopedOut || upsideDown) this.crash(loopedOut ? 'looped out' : 'upside down');
  }

  crash(why) {
    if (this.crashed) return;
    this.crashed = true;
    this.wheelie = 0;
    this.events.push({ name: 'WIPEOUT', points: 0, crash: true, why });
  }
}
