// Raycast-suspension rigid body for the bikes. Forward is +Z, up is +Y.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';

const G = 14; // heavier than real gravity so jumps feel weighty rather than floaty
const V = () => new THREE.Vector3();
const up = V(), fwd = V(), right = V(), force = V(), torque = V();
const r = V(), pv = V(), n = V(), wf = V(), wr = V(), f = V(), tmp = V(), ground = V();
const q = new THREE.Quaternion(), qi = new THREE.Quaternion();

/** Angle from the bike to the track ahead, + when the track goes right. 0 when riding across or against it. */
export function guideTo(v, world, s) {
  const { tan } = world.pointAt(s + 4 + Math.abs(v.speed) * 0.35);
  fwd.set(0, 0, 1).applyQuaternion(v.quat);
  const off = Math.atan2(fwd.z * -tan.x + fwd.x * tan.z, fwd.x * tan.x + fwd.z * tan.z);
  return Math.abs(off) < 0.6 ? off : 0;
}

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec;
    this.world = world;
    this.pos = V();
    this.quat = new THREE.Quaternion();
    this.vel = V();
    this.ang = V(); // world-space angular velocity
    const [w, h, l] = [0.7, 1.3, spec.base * 1.25];
    this.inertia = V().set(h * h + l * l, w * w + l * l, w * w + h * h).multiplyScalar(spec.mass / 12);
    const hz = spec.base / 2;
    this.wheels = [hz, -hz].map((z) => ({
        local: new THREE.Vector3(0, 0, z), front: z > 0, comp: 0, contact: false,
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
    this.bar = 0;        // steering the rider is asking for, smoothed
    this.slide = 0;      // angle the back is held out at
    this.hold = 1;       // fades out as the tyres leave the ground
    this.lean = 0;       // how far the bike is banked, + left
    this.brake = 0;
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

  /**
   * Suspension is a real two-wheel spring model. Steering is not left to the tyres to sort out: the rider asks for a
   * corner, grip decides how tight it may be, and a slide is an angle that is held and released, so it never snaps.
   */
  step(dt, input) {
    const s = this.spec, world = this.world;
    up.set(0, 1, 0).applyQuaternion(this.quat);
    fwd.set(0, 0, 1).applyQuaternion(this.quat);
    right.crossVectors(fwd, up); // rider's right
    force.set(0, -G * s.mass, 0);
    torque.set(0, 0, 0);

    const speed = this.vel.dot(fwd);
    const wanted = clamp(input.steer || 0, -1, 1);
    // quick to flick from side to side, a little calmer building up from straight
    this.bar = lerp(this.bar, wanted, 1 - Math.exp(-dt * (wanted * this.bar < 0 ? 16 : wanted ? 9 : 13)));
    this.brake = input.parked ? 0 : input.brake || 0; // for the levers
    const boosting = input.boost && this.boost > 0.02 && input.throttle > 0;
    this.boost = clamp(this.boost + (boosting ? -0.35 : 0.08) * dt, 0, 1);

    const wasAir = this.airTime;
    let contacts = 0, rearContact = false, frontContact = false, mud = 0;
    ground.set(0, 0, 0);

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
      ground.add(n);
      w.mud = world.mudAt(w.ground.x, w.ground.z);
      mud = Math.max(mud, w.mud);
    }

    // tyres keep steering through the small hops between bumps
    this.hold = contacts ? 1 : Math.max(0, this.hold - dt * 6);
    this.airTime = contacts ? 0 : this.airTime + dt;
    if (contacts) ground.normalize(); else ground.set(0, 1, 0);
    wf.copy(fwd).addScaledVector(ground, -fwd.dot(ground)).normalize(); // along the ground
    wr.crossVectors(wf, ground);
    const vLong = this.vel.dot(wf), vLat = this.vel.dot(wr), pace = Math.abs(vLong);
    let yawRate = 0;

    if (this.hold > 0) {
      const grip = s.grip * (1 - mud * 0.3) * (1 + Math.abs(this.slide) * 0.5) * this.hold; // hardest corner the tyres can hold; a slide digs in
      // ---- drive and brakes ----
      let drive = 0;
      if (rearContact && input.throttle > 0) {
        const curve = clamp(1 - Math.max(0, vLong) / (s.top * (boosting ? 1.25 : 1)), 0, 1);
        drive = (s.drive / s.mass) * input.throttle * Math.min(1, curve * 1.8) * (boosting ? 1.45 : 1) * (1 - mud * 0.2);
      }
      if (contacts && input.brake > 0) {
        if (vLong > 1) drive -= 13 * input.brake * (1 - mud * 0.25);
        else if (rearContact && vLong > -7 && !input.parked) drive -= (s.drive / s.mass) * 0.5 * input.brake;
      }
      if (contacts) {
        drive -= vLong * (0.012 + mud * 0.1); // rolling resistance, heavier in mud
        if ((input.parked || (!input.throttle && !input.brake)) && pace < 4) drive -= vLong * (input.parked ? 10 : 2);
      }

      // ---- cornering ----
      // full bar asks for everything the tyres have; at low speed the turning circle is the limit instead
      const corner = this.bar * Math.min(grip, (pace * pace) / s.circle);
      const path = pace > 0.3 ? (corner / Math.max(pace, 1.5)) * Math.sign(vLong || 1) : 0;
      // brake or boost with the bars turned and the back steps out; mud makes it looser
      const loose = clamp((pace - 5) / 5, 0, 1) * (contacts ? 1 : 0);
      const kick = input.throttle > 0 && boosting ? 0.3 : 0;
      const wantSlide = this.bar * loose * Math.min(0.62, (vLong > 4 ? input.brake || 0 : 0) * 0.55 + kick + mud * 0.2 * (input.throttle || 0));
      this.slide = lerp(this.slide, wantSlide, 1 - Math.exp(-dt * (Math.abs(wantSlide) > Math.abs(this.slide) ? 5 : 3.2)));
      const slip = pace > 2 ? Math.atan2(-vLat, pace) : 0; // + when the nose points further right than the bike travels
      yawRate = path + (pace > 2 && vLong > 0 ? (this.slide - slip) * 3.5 : 0);
      // let go of the bars and the bike settles onto the line of the track
      if (input.guide && Math.abs(wanted) < 0.15) yawRate += clamp(input.guide * 1.6, -0.5, 0.5) * clamp(pace / 10, 0, 1) * (1 - Math.abs(wanted) / 0.15);

      const side = clamp(vLong * path + (-Math.sin(this.slide) * pace - vLat) * 9, -grip * 1.5, grip * 1.5);
      drive -= Math.abs(slip) * pace * 0.12 * Math.sign(vLong); // scrubbing sideways costs speed
      f.copy(wf).multiplyScalar(drive).addScaledVector(wr, side);
      force.addScaledVector(f, s.mass);
      // squat under power, dive under brakes
      if (contacts) torque.addScaledVector(right, drive * s.mass * s.wheelR * 0.45);

      for (const w of this.wheels) {
        if (!w.contact) continue;
        const spinning = !w.front && input.throttle > 0 ? w.mud * 0.8 + Math.max(0, 1 - pace / 9) * 0.7 : 0;
        w.slip = clamp(Math.abs(w.front ? slip * 0.5 : slip) * 2.2 * clamp(pace / 8, 0, 1) + Math.abs(this.bar) * pace * 0.006 + spinning, 0, 1);
        w.spin += (vLong / s.wheelR + (w.front ? 0 : w.slip * input.throttle * 18)) * dt;
        if (pace > 1.5) world.dig(w.ground.x, w.ground.z, dt * 0.5 * (0.4 + w.slip));
      }
      // what the bars show: turned in at a crawl, nearly straight at speed, opposite lock in a slide
      this.steer = lerp(this.steer, this.bar * s.steer / (1 + pace * 0.13) - slip * 0.75, 1 - Math.exp(-dt * 14));
    } else {
      this.slide = lerp(this.slide, 0, 1 - Math.exp(-dt * 4));
      this.steer = lerp(this.steer, this.bar * 0.25, 1 - Math.exp(-dt * 9));
    }

    // air drag
    force.addScaledVector(this.vel, -this.vel.length() * 0.12);

    // angular velocity in body axes: x = pitch (+ nose down), y = yaw (+ left), z = roll
    qi.copy(this.quat).invert();
    const w = tmp.copy(this.ang).applyQuaternion(qi);
    const t = torque.applyQuaternion(qi);
    w.x += (t.x / this.inertia.x) * dt;

    const pitch = Math.asin(clamp(fwd.y, -1, 1)); // + nose up
    const roll = Math.atan2(-right.y, up.y);      // + right side down
    const lean = input.lean || 0;                 // +1 = lean back

    if (contacts) {
      // rider balance: roll is held upright, pitch is where the skill is
      w.z += (-roll * 60 - w.z * 14) * dt;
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
      // air control
      w.x += -lean * 4.6 * dt;
      w.x *= Math.exp(-dt * (lean ? 0.6 : 2.6));
      if (!lean) {
        // settle the nose onto the flight path so a clean release lands clean
        const flight = clamp(Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z)), -0.5, 0.5);
        w.x += (pitch - flight) * 5 * dt * (up.y > 0.4 ? 1 : 0);
      }
      w.z += (-roll * 9 - w.z * 4.5) * dt * (up.y > 0 ? 1 : 0);
      // in the air the bars only nudge the bike round; it always points roughly where it is flying
      if (up.y > 0.4 && pace > 4) yawRate += this.bar * 0.5 - Math.atan2(-vLat, pace) * 1.5;
    }
    w.y = lerp(w.y, -yawRate, 1 - Math.exp(-dt * (contacts ? 22 : 5)));

    // whip: the bike is thrown sideways under the rider and pulled back on release
    const whipTarget = !contacts && this.airTime > 0.22 ? wanted : 0;
    this.whip = lerp(this.whip, whipTarget, 1 - Math.exp(-dt * (whipTarget ? 4 : 9)));
    this.peakWhip = Math.max(this.peakWhip, Math.abs(this.whip));

    // the bike banks as far as the corner really needs, and the rider starts it a touch early
    const targetLean = this.hold > 0 ? -clamp(Math.atan((vLong * yawRate) / G) + this.bar * 0.06, -0.92, 0.92) : 0;
    this.lean = lerp(this.lean, targetLean, 1 - Math.exp(-dt * (contacts ? 9 : 5)));

    this.ang.copy(w).applyQuaternion(this.quat);
    this.vel.addScaledVector(force, dt / s.mass);
    this.pos.addScaledVector(this.vel, dt);
    const len = this.ang.length();
    if (len > 1e-6) this.quat.premultiply(q.setFromAxisAngle(tmp.copy(this.ang).divideScalar(len), len * dt)).normalize();

    // never sink through the ground
    const gy = world.heightAt(this.pos.x, this.pos.z) + s.wheelR * 0.5;
    if (this.pos.y < gy) { this.pos.y = gy; if (this.vel.y < 0) this.vel.y = 0; }

    this.score(dt, contacts, rearContact, frontContact, wasAir, pitch);
  }

  score(dt, contacts, rear, front, wasAir, pitch) {
    if (!contacts) this.spinAccum += tmp.copy(this.ang).dot(right) * dt; // + = nose up (backflip)

    if (contacts && wasAir > 0.25) {
      // touchdown
      up.set(0, 1, 0).applyQuaternion(this.quat);
      fwd.set(0, 0, 1).applyQuaternion(this.quat);
      const g = this.world.normalAt(this.pos.x, this.pos.z, n);
      const flat = up.dot(g), crossed = Math.abs(this.whip) > 0.88 && wasAir > 0.6;
      if (flat < 0.4 || crossed) this.crash(crossed ? 'whip' : 'bad angle');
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

    if (rear && !front && pitch > 0.3) this.wheelie += dt;
    else if (front || !contacts) {
      if (this.wheelie > 1) this.events.push({ name: `WHEELIE ${this.wheelie.toFixed(1)}s`, points: Math.round(this.wheelie * 150) });
      this.wheelie = 0;
    }

    up.set(0, 1, 0).applyQuaternion(this.quat);
    const ground = this.pos.y - this.world.heightAt(this.pos.x, this.pos.z);
    const loopedOut = rear && pitch > 1.35;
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
