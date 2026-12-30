// A motorcycle and its rider as real weights. The bike moves because of gravity, the ground pushing on its tyres (or on
// whatever else touches down), its wheels spinning up or slowing down, and the rider shifting their body.
//
// `help` (1 normal, 0 raw) is a rider's skill added on top: it feathers gas and brakes, and it may tip, steady or catch the
// bike with a limited twist (`foot`, `calm`, `even`). It never starts a turn that was not asked for and never touches the
// path through the air. At 0 those are gone and the air leaves nothing but momentum; `npm test` checks that.
//
// The rider steers the way riders do. The player asks for a corner; to lean into it the bars first go the other way, the
// tyres run out from under the weight, and the lean is then what carries the bike round. In a slide the front wheel
// keeps pointing where the bike is going. A tyre that is asked for more than its grip lets go.
//
// Forward is +Z, up is +Y, left is +X. SI units throughout.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';

export const G = 9.81;
const TAU = Math.PI * 2, SUB = 1 / 480;
const nearest = (a) => a - Math.round(a / TAU) * TAU;
const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const fade = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const WHEEL = 0.42;       // spin inertia of a wheel with its tyre, kg m² (scaled by its size)
const TYRE = 52000;       // how stiff a knobbly at trail pressure is, N/m
const CORNER = 9;         // side force per radian of slip, as a share of the load
const CAMBER = 0.92;      // side force a leaning tyre makes by itself, as a share of load x tan(lean)
const BED = 0.24;         // metres a tyre rolls before its grip has fully built up
const GRIP = { dirt: 1.15, grass: 0.95, mud: 0.84 };

/** How hard a tyre pulls for how much is asked: proportional at first, then levelling off at its limit. */
const bite = (z) => z / Math.cbrt(1 + Math.abs(z) ** 3);
const unbite = (g) => g / Math.cbrt(1 - Math.abs(g) ** 3);

const A = new THREE.Matrix3(), inv = new THREE.Matrix3(), R = new THREE.Matrix4(), spin = new THREE.Quaternion();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), force = new THREE.Vector3(), torque = new THREE.Vector3();
const axle = new THREE.Vector3(), normal = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), down = new THREE.Vector3();
const hub = new THREE.Vector3(), touch = new THREE.Vector3(), move = new THREE.Vector3(), origin = new THREE.Vector3(), speedO = new THREE.Vector3();
const ground = {};

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec;
    this.world = world;
    this.simulated = true;
    this.pos = new THREE.Vector3();     // between the axles, where the model hangs
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();     // of the centre of weight
    this.centre = new THREE.Vector3();  // centre of weight, in the world
    this.L = new THREE.Vector3();       // angular momentum about it, wheels and rider included
    this.w = new THREE.Vector3();       // rotation, in the bike's own axes
    this.body = new THREE.Vector3();    // how far the rider's weight has moved from its usual place: left, up, forward
    this.bodyV = new THREE.Vector3();
    this.twist = new THREE.Vector3();   // how far the rider's torso has turned against the bike
    this.twistV = new THREE.Vector3();
    this.com = new THREE.Vector3();     // centre of weight, in the bike's own axes
    this.wheels = [1, -1].map((side) => ({
      front: side > 0, side, comp: 0, contact: false, rate: 0, spin: 0, slip: 0, mud: 0, load: 0, ground: new THREE.Vector3(),
      ex: 0, ey: 0, fx: 0, camber: 0, mu: 1, ny: 1, nr: 0, drive: 0, stop: 0,
    }));
    const m = spec.mass, M = m + spec.rider, half = spec.base / 2;
    this.M = M;
    this.iw = WHEEL * (spec.wheelR / 0.311) ** 3;
    // springs: a third of the travel used up just sitting there, firmer towards the end
    this.spring = (M * G * 0.5) / (spec.rest * 0.33 * 1.2);
    this.damp = [0.34, 0.5].map((z) => z * 2 * Math.sqrt(this.spring * M * 0.5)); // squeezing, springing back
    this.inertia = [m * 0.17 * (half / 0.63) ** 2, m * 0.155 * (half / 0.63) ** 2, m * 0.045]; // pitch, yaw, roll
    this.reset(0);
  }

  reset(s, lateral = 0) {
    const { pos, tan } = this.world.pointAt(s, lateral), spec = this.spec, half = spec.base / 2;
    const yaw = Math.atan2(tan.x, tan.z), h = (d) => this.world.rideAt(pos.x + tan.x * d, pos.z + tan.z * d);
    const slope = Math.asin(clamp((h(half) - h(-half)) / spec.base, -0.9, 0.9));
    this.quat.setFromEuler(new THREE.Euler(-slope, yaw, 0, 'YXZ'));
    for (const o of [this.vel, this.L, this.w, this.body, this.bodyV, this.twist, this.twistV]) o.set(0, 0, 0);
    for (const w of this.wheels) Object.assign(w, { comp: spec.rest * 0.33, contact: true, rate: 0, slip: 0, load: this.M * G * 0.5, ex: 0, ey: 0, fx: 0, camber: 0, drive: 0, stop: 0 });
    this.pos.set(pos.x, (h(half) + h(-half)) / 2 + spec.wheelR + spec.rest * 0.17 - 0.012, pos.z);
    this.crashed = this.failed = false;
    this.struck = null;
    this.foot = this.calm = this.even = 0;
    this.measure();
    this.centre.copy(this.com).applyQuaternion(this.quat).add(this.pos);
    this.bar = this.ask = 0;          // what the player asks for: smoothed, and as sideways acceleration
    this.tilt = this.tiltV = 0;       // the lean being aimed for
    this.steer = 0;
    this.gas = this.brake = this.drag = this.surge = 0;
    this.stand = 0;
    this.turnRate = 0;
    this.settle = 1;                  // how far it has settled after a landing
    this.keep = null;                 // the direction to hold while the bars are let go
    this.heading = this.course = yaw;
    this.speed = this.slide = this.lean = this.pitch = this.climb = 0;
    this.airTime = this.wheelie = this.flipped = this.whip = this.peakWhip = this.thrown = 0;
    this.lookTimer = 0;
    this.landing = null;
    this.legs = this.spec.rider * G;
    this.events = [];
  }

  get grounded() { return this.wheels[0].contact || this.wheels[1].contact; }

  /** Works out where the weight sits and how hard the whole thing is to turn, with the rider where they are now. */
  measure() {
    const s = this.spec, m = s.mass, r = this.crashed ? 0 : s.rider, M = this.M = m + r;
    const x = this.body.x, y = s.seat[0] + this.body.y - s.bikeY, z = s.seat[1] + this.body.z, u = (m * r) / M;
    this.com.set((r * x) / M, s.bikeY + (r * y) / M, (r * z) / M);
    this.apart = [x, y, z, u];
    const [ip, iy, ir] = this.inertia, jr = r ? 1 : 0;
    A.set(
      ip + jr * 5.5 + u * (y * y + z * z), -u * x * y, -u * x * z,
      -u * x * y, iy + jr * 2 + u * (x * x + z * z), -u * y * z,
      -u * x * z, -u * y * z, ir + jr * 5.5 + u * (x * x + y * y));
    inv.copy(A).invert();
  }

  /** What is left of the momentum after the wheels and the rider's own movement is the turning of the bike. */
  turnFromMomentum() {
    const [x, y, z, u] = this.apart, d = this.bodyV, t = this.twistV, [f, r] = this.wheels, w = this.w;
    w.copy(this.L).applyQuaternion(spin.copy(this.quat).conjugate());
    const j = this.crashed ? 0 : 1, sf = this.iw * f.rate, cos = Math.cos(this.steer), sin = Math.sin(this.steer), rake = this.spec.rake;
    w.x -= u * (y * d.z - z * d.y) + j * 5.5 * t.x + this.iw * r.rate + sf * cos;
    w.y -= u * (z * d.x - x * d.z) + j * 2 * t.y + sf * sin * Math.sin(rake);
    w.z -= u * (x * d.y - y * d.x) + j * 5.5 * t.z + sf * sin * Math.cos(rake);
    w.applyMatrix3(inv);
  }

  /** Bumped by another rider. */
  shove(x, z) {
    this.centre.x += x; this.centre.z += z;
    this.vel.x += clamp(x * 6, -2, 2); this.vel.z += clamp(z * 6, -2, 2);
  }

  step(dt, input) {
    if (!this.crashed) this.ride(dt, input);
    else for (const w of this.wheels) { w.drive = 0; w.stop = 60; }
    const n = Math.max(1, Math.ceil(dt / SUB - 0.01));
    for (let i = 0; i < n && !this.failed; i++) this.move(dt / n);
    this.report(dt);
  }

  // ---------------------------------------------------------------- the laws of motion
  move(dt) {
    const s = this.spec, half = s.base / 2, world = this.world;
    this.measure();
    this.turnFromMomentum();
    const w = this.w, q = this.quat;
    // turn and travel
    v1.copy(w).applyQuaternion(q);
    const rate = v1.length();
    if (rate > 1e-9) { spin.setFromAxisAngle(v2.copy(v1).divideScalar(rate), rate * dt); q.premultiply(spin).normalize(); }
    this.centre.addScaledVector(this.vel, dt);
    origin.copy(this.com).applyQuaternion(q);
    this.pos.copy(this.centre).sub(origin);
    // speed of the bike's own frame: the centre of weight shifts inside it when the rider moves
    const share = this.crashed ? 0 : s.rider / this.M;
    speedO.copy(this.vel).sub(v2.crossVectors(v1, origin)).sub(v3.copy(this.bodyV).multiplyScalar(share).applyQuaternion(q));

    R.makeRotationFromQuaternion(q);
    const e = R.elements, left = v2.set(e[0], e[1], e[2]);
    force.set(0, 0, 0);
    torque.set(0, 0, 0);
    let lift = 0, sideways = 0; // the push along the bike's own up and left, which the rider feels through legs and arms

    for (const wh of this.wheels) {
      const rake = wh.front ? Math.tan(s.rake) : 0.12, stroke = Math.hypot(1, rake), y = wh.comp - s.rest * 0.5;
      hub.set(0, y, half * wh.side - rake * y).applyQuaternion(q).add(this.pos);
      if (wh.front) axle.set(Math.cos(this.steer), Math.sin(this.steer) * Math.sin(s.rake), Math.sin(this.steer) * Math.cos(s.rake)).applyQuaternion(q);
      else axle.copy(left);
      world.groundAt(hub.x, hub.z, ground);
      normal.set(ground.nx, ground.ny, ground.nz);
      // lowest point of a round-shouldered tyre
      const flat = axle.dot(normal);
      down.copy(axle).multiplyScalar(flat).sub(normal);
      if (down.lengthSq() < 1e-6) down.copy(normal).negate();
      down.normalize();
      const crown = s.wheelW * 0.5;
      touch.copy(hub).addScaledVector(down, s.wheelR - crown).addScaledVector(normal, -crown);
      world.groundAt(touch.x, touch.z, ground);
      normal.set(ground.nx, ground.ny, ground.nz);
      const sink = (ground.y - touch.y) * normal.y, last = wh.contact;
      wh.contact = sink > 0;
      const comp = wh.comp;
      const push = this.spring * comp * (1 + (0.6 * comp) / s.rest) + 90000 * Math.max(0, comp - s.rest * 0.86);
      if (!wh.contact) {
        const back = Math.min(push / this.damp[1], 3);
        wh.comp = Math.max(0, comp - back * dt);
        wh.load = wh.fx = wh.camber = 0;
        wh.ex = wh.ey = 0;
        this.turnWheel(wh, 0, dt);
        continue;
      }
      // how fast the bottom of the tyre is moving over the ground
      touch.addScaledVector(normal, sink);
      move.copy(speedO).add(v3.crossVectors(v1, v3.copy(touch).sub(this.pos)));
      const closing = -move.dot(normal);
      const load = clamp(TYRE * sink * (1 + Math.max(0, sink - 0.06) * 25) + 260 * closing, 0, 16000);
      if (!last && closing > 0) this.hit = Math.max(this.hit || 0, closing);
      along.crossVectors(axle, normal).normalize();
      across.crossVectors(normal, along); // to the left
      const vx = move.dot(along), vy = move.dot(across), r = s.wheelR - sink, roll = wh.rate * r;
      const mud = world.mudAt(touch.x, touch.z), wild = 1 - world.trackAt(touch.x, touch.z);
      const mu = (this.crashed ? 0.62 : lerp(GRIP.dirt, GRIP.grass, wild) * (1 - mud) + GRIP.mud * mud), max = mu * load;
      // the tread bends before it slides; `ex`, `ey` are how far
      const sx = vx - roll, sy = vy, k = (CORNER * load) / BED, fresh = Math.abs(roll) / BED;
      wh.ex = (wh.ex + sx * dt) / (1 + fresh * dt);
      wh.ey = (wh.ey + sy * dt) / (1 + fresh * dt);
      // (a tyre leaning left pushes the bike left)
      const lean = -axle.dot(normal) / Math.max(0.3, Math.sqrt(1 - flat * flat));
      wh.camber = this.crashed ? 0 : load * CAMBER * clamp(lean, -1.6, 1.6) * fade(0.2, 2, Math.abs(vx));
      let fx = -k * (wh.ex + sx * 0.012), fy = -k * (wh.ey + sy * 0.012) + wh.camber;
      const ask = Math.hypot(fx, fy);
      if (ask > 1e-6 && max > 0) {
        const z = ask / max, got = bite(z) / z;
        fx *= got; fy *= got;
        if (z > 1.6) { const cut = 1.6 / z; wh.ex *= cut; wh.ey = (wh.ey - wh.camber / k) * cut + wh.camber / k; }
      } else fx = fy = 0;
      const drag = load * (0.028 + mud * 0.1 + wild * 0.04) * clamp(vx * 2, -1, 1); // soft ground
      wh.fx = fx; wh.load = load; wh.mu = mu; wh.mud = mud;
      wh.ny = normal.y; wh.nr = -normal.dot(this.leftFlat || left);
      const skid = Math.hypot(sx, sy);
      wh.slip = ease(wh.slip, clamp((skid - 0.4) / 5, 0, 1), 20, dt);
      wh.ground.copy(touch);
      v3.copy(normal).multiplyScalar(load).addScaledVector(along, fx - drag).addScaledVector(across, fy);
      force.add(v3);
      torque.add(down.copy(touch).sub(this.centre).cross(v3));
      // the spring takes what the ground pushes along its stroke; the rest goes straight into the frame
      const up = (v3.x * e[4] + v3.y * e[5] + v3.z * e[6] - rake * (v3.x * e[8] + v3.y * e[9] + v3.z * e[10])) / stroke;
      lift += v3.x * e[4] + v3.y * e[5] + v3.z * e[6];
      sideways += v3.x * e[0] + v3.y * e[1] + v3.z * e[2];
      const over = up - push, quick = this.damp[0] * 1.2; // hard hits open the shock up, so they do not kick
      const travel = over > quick ? 1.2 + (over - quick) / (this.damp[0] * 0.55) : over / this.damp[over > 0 ? 0 : 1];
      wh.comp = clamp(comp + clamp(travel, -4, 9) * dt / (1 + ((TYRE + this.spring) / this.damp[0]) * dt), 0, s.rest);
      this.turnWheel(wh, fx * r, dt);
      if (Math.abs(vx) > 1) world.dig(touch.x, touch.z, dt * 0.5 * (0.4 + wh.slip));
    }

    // bars, seat and helmet
    if (this.crashed || e[5] < 0.62) this.scrape(e, dt);
    if (this.foot) { torque.x += this.foot * this.leftFlat.z * -1; torque.z += this.foot * this.leftFlat.x; }
    if (this.calm) torque.y -= this.calm;
    if (this.even) torque.addScaledVector(this.leftFlat, -this.even); // about a level axis: leaned over, the nose must drop without swinging round
    // air
    const pace = this.vel.length();
    force.addScaledVector(this.vel, -0.4 * pace);

    // the rider is on legs and arms, not bolted down
    if (!this.crashed) {
      const b = this.body, bv = this.bodyV, m = s.rider, stiff = m * 175, held = (lift * m) / this.M;
      this.legs = ease(this.legs, clamp(held, 0, m * 24), 7, dt);
      const pushLegs = this.legs + stiff * (this.stand - b.y) - m * 17 * bv.y;
      bv.y += (Math.max(-m * 6, pushLegs) / m - lift / this.M) * (this.M / s.mass) * dt * 0.6;
      b.y += bv.y * dt;
      if (b.y < -0.34) { b.y = -0.34; bv.y = Math.max(0, bv.y); }
      if (b.y > 0.2) { b.y = 0.2; bv.y = Math.min(0, bv.y); }
      this.leaning = ease(this.leaning || 0, sideways, 10, dt);
      bv.x -= ((sideways - this.leaning) / this.M) * (this.M / s.mass) * dt * 0.6; // a sudden shove moves the bike under them
      b.x = clamp(b.x, -0.24, 0.24);
      for (const a of ['x', 'z']) { bv[a] += ((this.shift[a] - b[a]) * 110 - bv[a] * 20) * dt; b[a] += bv[a] * dt; }
      const t = this.twist, tv = this.twistV;
      for (const a of ['x', 'y', 'z']) { tv[a] += ((this.turn[a] - t[a]) * 70 - tv[a] * 16) * dt; t[a] += tv[a] * dt; }
    }

    this.vel.addScaledVector(force, dt / this.M);
    this.vel.y -= G * dt;
    this.L.addScaledVector(torque, dt);
    if (!Number.isFinite(this.vel.x + this.L.x + this.L.y)) this.failed = true;
  }

  /** Motor and brake against the ground. In the air there is no ground, so the bike itself feels all of it. */
  turnWheel(wh, resist, dt) {
    wh.rate += ((wh.drive - resist) / this.iw) * dt;
    if (wh.stop) { const most = (wh.stop / this.iw) * dt; wh.rate -= clamp(wh.rate, -most, most); }
    wh.spin += wh.rate * dt;
  }

  /** Whatever else touches the ground pushes back too, and scrapes. */
  scrape(e, dt) {
    const s = this.spec, [bx, by, bz] = s.bar;
    this.struck = null;
    const points = [[bx, by, bz, 'bars'], [-bx, by, bz, 'bars'], [0, s.tail[0], s.tail[1], 'tail'], [0.16, -0.06, 0, 'peg'], [-0.16, -0.06, 0, 'peg'], [0, s.seat[0] - 0.1, 0, 'seat']];
    if (!this.crashed) points.push([this.body.x, s.seat[0] + 0.42 + this.body.y, 0.1 + this.body.z, 'helmet']);
    for (const [x, y, z, name] of points) {
      touch.set(x, y, z).applyQuaternion(this.quat).add(this.pos);
      this.world.groundAt(touch.x, touch.z, ground);
      const deep = (ground.y - touch.y) * ground.ny;
      if (deep <= 0) continue;
      normal.set(ground.nx, ground.ny, ground.nz);
      move.copy(speedO).add(v3.crossVectors(v1, v3.copy(touch).sub(this.pos)));
      const closing = -move.dot(normal), push = clamp(26000 * deep + 700 * closing, 0, 9000);
      move.addScaledVector(normal, closing);
      const slip = move.length();
      v3.copy(normal).multiplyScalar(push);
      if (slip > 1e-4) v3.addScaledVector(move, (-0.55 * push * Math.min(1, slip * 4)) / slip);
      force.add(v3);
      torque.add(down.copy(touch).sub(this.centre).cross(v3));
      if (name !== 'peg') this.struck = name;
    }
  }

  // ---------------------------------------------------------------- the rider
  /** Turns what the player asks for into bars, throttle, brakes and body weight, plus the riding aid's limited twists. */
  ride(dt, input) {
    const s = this.spec, M = this.M, [front, rear] = this.wheels, help = input.help ?? 1;
    const e = R.makeRotationFromQuaternion(this.quat).elements;
    // level axes: left and forward of the bike, whatever it is doing
    const flat = Math.hypot(e[0], e[2]) || 1, lx = e[0] / flat, lz = e[2] / flat;
    (this.leftFlat ??= new THREE.Vector3()).set(lx, 0, lz);
    const pace = this.vel.x * -lz + this.vel.z * lx, aside = -(this.vel.x * lx + this.vel.z * lz); // forward, right
    const wf = front.contact, wr = rear.contact, on = wf || wr, load = front.load + rear.load;
    const roll = v1.copy(this.w).applyQuaternion(this.quat).dot(v2.set(-lz, 0, lx)), yaw = -v1.y; // both + right
    const nose = Math.asin(clamp(e[9], -1, 1)), noseUp = -this.w.x;
    this.airTime = on ? 0 : this.airTime + dt;

    // hands take time too: a key is a push on the bars that builds up, not a switch
    const want = clamp(input.steer || 0, -1, 1), same = want * this.bar >= 0 && Math.abs(want) > Math.abs(this.bar);
    this.bar += clamp(want - this.bar, -dt * (same ? 6 : 9), dt * (same ? 6 : 9));
    const grab = (from, to, up, off = 9) => from + clamp(to - from, -dt * off, dt * up);
    this.gas = grab(this.gas, clamp(input.throttle || 0, 0, 1), 5);
    this.brake = grab(this.brake, clamp(input.brake || 0, 0, 1), 7);
    const sit = clamp(input.lean || 0, -1, 1); // + leans back
    const drag = this.drag = grab(this.drag, clamp(+input.rear || 0, 0, 1), 9, 3); // the rear brake is let off gently, or the tyre would bite and throw the bike

    // where the weight really is, seen from the tyres
    let bx = 0, by = 0, bz = 0, n = 0;
    for (const w of [front, rear]) if (w.contact) { bx += w.ground.x; by += w.ground.y; bz += w.ground.z; n++; }
    const cx = this.centre.x - (n ? bx / n : this.pos.x), cy = this.centre.y - (n ? by / n : this.pos.y - s.wheelR), cz = this.centre.z - (n ? bz / n : this.pos.z);
    const side = -(cx * lx + cz * lz), high = Math.max(0.3, cy), leanNow = Math.atan2(side, high);
    // ---- the corner that is asked for, and the lean that goes with it ----
    const mu = wr ? rear.mu : wf ? front.mu : 1, bank = on ? Math.atan2((wf ? front.nr : 0) + (wr ? rear.nr : 0), (wf ? front.ny : 0) + (wr ? rear.ny : 0)) : 0;
    const way = Math.sign(this.bar) || 1, edge = Math.atan(mu * lerp(0.95, 0.68, help)) + bank * way; // a berm holds the bike up
    const most = Math.min(G * Math.tan(clamp(edge, 0.15, lerp(0.98, 0.78, help))), (pace * pace * Math.tan(s.lock * 0.9)) / s.base, Math.max(0, pace) * lerp(1.9, 1.35, help)); // nobody spins a bike on the spot
    const loose = fade(0.12, 0.5, Math.abs(this.slide)); // the back is stepping out
    // first land, then turn
    this.settle = on ? Math.min(1, this.settle + dt / 0.4) : Math.min(this.settle, 1 - fade(0.12, 0.4, this.airTime));
    let ask = this.bar * most * lerp(1, 0.25 + 0.75 * this.settle, help) * (1 - help * Math.max(0.5 * loose, 0.5 * drag));
    const course = pace > 1.5 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(-lz, lx);
    if (Math.abs(this.bar) > 0.02 || !on || pace < 1.5) this.keep = null;
    else {
      // bars let go: hold the line the bike is on, and nothing else
      if (this.keep === null && Math.abs(yaw) < 0.1 && Math.abs(leanNow) < 0.05 && Math.abs(this.tilt) < 0.03) this.keep = course;
      if (this.keep !== null) ask = clamp(nearest(course - this.keep) * pace * 2.2, -2.2, 2.2);
    }
    this.ask = ask;
    const f = s.flick, goal = Math.atan(ask / G);
    const tiltA = clamp((goal - this.tilt) * f * f - this.tiltV * 2 * f, -34, 34);
    // at low speed it can only be tipped slowly: the tyres have to roll out from under the weight
    const quick = 0.3 + 0.18 * Math.max(0, pace);
    this.tiltV = clamp(this.tiltV + tiltA * dt, -quick, quick);
    this.tilt += this.tiltV * dt;
    if (!on) { this.tilt = clamp(leanNow, -0.9, 0.9); this.tiltV = clamp(roll, -2, 2); } // start from however it lands

    const tall = Math.hypot(side, high), ir = A.elements[8];
    const flick = clamp(tiltA + (this.tilt - leanNow) * 62 + (this.tiltV - roll) * 15, -40, 40); // how fast to tip it, rad/s²

    // Tipping it in: all of it through the bars when raw. The riding aid has the rider's body do most of that work, so the
    // bike does not first swing the other way.
    const bodily = help * 0.85;

    // ---- bars ----
    const crawl = 1 - fade(1.6, 4.2, pace);
    let turnTo = 0;
    if (wf && load > 40) {
      const up = Math.max(load, M * G * 0.5);
      // side force that both holds the corner and tips the weight: this is where counter-steering comes from
      const hold = up * Math.tan(clamp(leanNow, -1.1, 1.1)), tip = (-ir * flick) / (tall * Math.cos(leanNow));
      const spinning = clamp(((G * Math.tan(clamp(leanNow, -1, 1))) / Math.max(3, pace) - yaw) * 36, -72, 72) * A.elements[4] / s.base;
      const part = clamp(front.load / Math.max(1, load), 0.15, 0.75), room = Math.sqrt(Math.max(0.05, 1 - (front.fx / Math.max(1, front.mu * front.load)) ** 2));
      const need = clamp((hold * part + tip * 0.75 * (1 - bodily) + spinning + front.camber) / Math.max(60, front.mu * front.load * room), -0.93, 0.93);
      const slip = (unbite(need) * front.mu) / CORNER;
      const fx = pace, fy = aside + yaw * (s.base * 0.5 - this.com.z);
      const dynamic = Math.atan2(fy, Math.max(1.5, fx)) + slip;
      turnTo = lerp(dynamic * Math.cos(leanNow) / Math.cos(s.rake), this.bar * Math.min(s.lock, 1.25 * Math.atan((s.base * 1.2) / Math.max(0.8, pace))), crawl);
    } else if (!on) turnTo = this.bar * 0.12 - clamp(this.slide || 0, -0.6, 0.6); // the front wheel looks where the bike is going, ready to land
    const arms = turnTo - this.steer;
    this.steer = clamp(this.steer + clamp(arms * (1 - Math.exp(-dt * 60)), -dt * 9, dt * 9), -s.lock, s.lock);

    // ---- feet: at walking pace a boot on the ground keeps it up ----
    this.airGas = !on && (this.airGas || this.gas < 0.1); // shut and opened again in the air: that is on purpose
    const paddle = on ? 1 - fade(2.2, 5, Math.abs(pace)) : 0;
    this.foot = paddle && Math.abs(leanNow) < 0.9 ? clamp(((this.tilt - leanNow) * 60 - roll * 14) * (ir + M * tall * tall) * 0.6 - M * G * side, -520, 520) * paddle : 0;
    if (on) this.foot += clamp(bodily * ir * flick, -900, 900) * (1 - paddle);
    // and at speed a boot dabbed on the inside saves a corner that is getting away (riding aid only)
    const astray = this.tilt - leanNow, far = Math.sign(astray) * Math.max(0, Math.abs(astray) - 0.09);
    const hard = clamp(load / (M * G), 1, 2.5);
    if (on && far && help) this.foot += help * (1 - paddle) * clamp(far * 4200 - roll * 200, -700 * hard, 700 * hard);

    // ---- body ----
    this.look(dt, pace, nose);
    const left0 = this.landing ? this.landing.time : 0.5; // time left in the air
    // Riding aid only: off the ground it slows a roll, spin or nose-dive the rider did not ask for, and brings the
    // bike back level and straight once the steering is let go. In "raw" none of this exists.
    this.calm = this.even = 0;
    if (on && help && pace > 1) {
      // on the ground it only works against a spin that is already under way; the rear brake may push the slide further
      const way = Math.sign(this.slide), over = Math.max(0, Math.abs(this.slide) - lerp(0.12, 0.55, drag));
      if (over && pace > 2) this.calm = -way * help * clamp(over * 1600 + Math.max(0, yaw * way) * 260, 0, 520);
      const wild = Math.abs(yaw) - Math.max(0.6, (1.35 * Math.abs(ask)) / Math.max(1, pace)) - 0.5 - drag * 1.2;
      if (wild > 0) this.calm = clamp(this.calm - Math.sign(yaw) * help * wild * 260, -560, 560);
    }
    if (!on && help) {
      const meant = sit || drag > 0.02 || this.brake > 0.02 || (this.airGas && this.gas > 0.2);
      if (!meant && this.landing) this.even = help * clamp((clamp(nearest(this.landing.pitch + 0.04 - nose) / Math.max(0.3, left0), -1.3, 1.3) - noseUp) * 130, -240, 240);
      const left = left0, back = this.bar && left > 0.5 ? 0 : 1, over = clamp(Math.abs(leanNow) - 0.5, 0, 0.6) * Math.sign(leanNow);
      const rollTo = back ? clamp(-leanNow * 2.2, -1.4, 1.4) : over ? -over * 4 : clamp(roll, -1.2, 1.2) * fade(0.5, 0.2, leanNow * Math.sign(roll));
      // how fast the nose swings round: leaned over, that is not the same as how fast the bike spins
      const w = v1.copy(this.w).applyQuaternion(this.quat), fl = Math.max(0.2, e[8] * e[8] + e[10] * e[10]);
      const swing = lerp(yaw, -(e[10] * (w.y * e[10] - w.z * e[9]) - e[8] * (w.x * e[9] - w.y * e[8])) / fl, clamp(fl * 1.6 - 0.4, 0, 1));
      const turnTo = back ? clamp(-this.slide * 1.8, -0.9, 0.9) : clamp(swing, -0.6, 0.6) * fade(0.55, 0.25, this.slide * Math.sign(swing)); // a whip grows through the jump, it does not snap
      this.foot = help * clamp((rollTo - roll) * 150, -330, 330);
      this.calm = help * clamp((turnTo - swing) * 600, -700, 700);
    }
    const accel = this.surge = ease(this.surge, on ? (rear.fx + front.fx) / M : 0, 5, dt) * fade(0.3, 2, Math.abs(pace)), still = help * (sit ? 0 : 1);
    let fore = clamp(accel * 0.03, -0.14, 0.18) * help, bend = 0, throwSide = 0, throwTurn = 0;
    if (sit) fore = -(sit > 0 ? 0.17 : 0.18) * s.base * sit; // as far as arms and legs reach on a bike this long
    const lifted = wr && !wf && nose - (this.slope || 0) > 0.12;
    if (lifted) {
      // on the back wheel the knees and hips do the balancing
      throwSide = clamp((this.tilt - leanNow) * 0.9 - roll * 0.2, -0.2, 0.2);
      fore += clamp(noseUp * 0.06, -0.08, 0.08); // meets a rising front by coming forward
      bend = clamp(-noseUp * 0.2, -0.4, 0.4);
    } else if (on) throwSide = -Math.sin(leanNow - bank) * 0.11; // stays more upright than the bike
    else {
      // in the air: push the bike about against their own weight, as far as arms and legs reach
      const off = this.landing ? nearest(this.landing.pitch - nose) - noseUp * Math.min(0.5, this.landing.time) : 0;
      const pull = sit ? sit : clamp(off * 1.6, -1, 1) * still;
      fore = -0.28 * pull;
      bend = 0.75 * pull; // chest goes down and back, nose comes up
      throwTurn = this.bar * lerp(1, 0.7 * fade(0, 0.7, this.airTime), help);
      throwSide = clamp(this.bar * -0.16 * lerp(1, fade(0, 0.5, this.airTime), help) + (leanNow * 0.25 + roll * 0.12) * (this.bar ? 0 : help), -0.2, 0.2);
    }
    (this.shift ??= new THREE.Vector3()).set(-throwSide, 0, fore);
    // the torso turns one way, so the bike turns the other
    const level = on || this.bar ? 0 : help;
    (this.turn ??= new THREE.Vector3()).set(bend, throwTurn * 0.75 + clamp(-yaw * 0.5, -0.5, 0.5) * level * -1, on ? -0.45 * this.tilt : throwTurn * -0.6 + clamp(leanNow * 0.9 + roll * 0.4, -0.7, 0.7) * level);
    const seated = on && Math.abs(leanNow) > 0.32 && !sit;
    this.stand += clamp((!on ? 0.04 : seated ? -0.06 : pace > 4 ? 0.08 : 0) - this.stand, -dt * 0.3, dt * 0.3);

    // ---- right hand and brakes ----
    this.drive(dt, input, { pace, help, sit, drag, nose, noseUp, on, leanNow });
  }

  drive(dt, input, { pace, help, sit, drag, nose, noseUp, on, leanNow }) {
    help = 1 - (1 - help) ** 3; // a little of it already keeps the front down
    const s = this.spec, M = this.M, [front, rear] = this.wheels, r = s.wheelR, rate = Math.abs(rear.rate);
    // an electric motor: full torque from nothing, then limited by power, then by how fast it can spin
    const limit = Math.min(s.torque, s.power / Math.max(8, rate)) * clamp((s.top / r * 1.03 - rear.rate) / (s.top / r * 0.06), 0, 1);
    let push = this.gas * limit, stopF = 0, stopR = 0;
    rear.drive = front.drive = front.stop = rear.stop = 0;
    if (input.parked) { front.stop = rear.stop = 400; return; }
    const coast = this.gas < 0.02 ? 9 * fade(2, 20, rate) : 0; // light drag from the motor when the gas is shut

    if (rear.contact) {
      const full = rear.mu * rear.load, sideways = rear.load * Math.abs(Math.tan(clamp(leanNow - Math.atan2(rear.nr, rear.ny), -1, 1)));
      const grip = r * Math.sqrt(Math.max(0.03 * full * full, 0.8 * full * full - sideways * sideways)); // what cornering leaves over
      if (help) {
        // traction help: ease off before the tyre spins right up
        const slipping = rear.rate * r - Math.max(0, pace), allowed = 1.1 + pace * 0.1;
        push *= 1 - help * 0.85 * fade(0.16, 0.42, Math.abs(this.slide));
        push = lerp(push, Math.min(push, grip * lerp(1, 0.3, clamp((slipping - allowed) / 2.5, 0, 1))), help);
        // and before the front comes up, unless the rider is leaning back for it
        if (sit <= 0) {
          const back = s.base * 0.5 + this.com.z, h = this.com.y + r, lean = nose - (this.slope || 0);
          const hold = (M * G * back / h) * r * clamp(0.8 - 0.32 * Math.abs(this.bar) - lean * 2.4 - noseUp * 0.7, 0, 1.1); // (turning needs weight on the front)
          push = lerp(push, Math.min(push, Math.max(hold, 0)), help);
        } else push *= 1 - help * 0.85 * fade(0.5, 1.7, noseUp); // leaning back it may come up as far as it likes, just not in a flash
      }
    }
    if (this.brake > 0.02) {
      if (on && pace < 0.6 && !this.gas) { // standing still: paddle it backwards
        rear.drive = -clamp((1.4 + pace) * 90, 0, 120) * this.brake;
        return;
      }
      const slow = clamp(pace / 1.5, 0.35, 1);
      stopF = this.brake * M * G * 0.95 * r * slow;
      stopR = this.brake * M * G * 0.42 * r * slow;
      if (help && on) {
        // brake help: just short of locking, and never over the bars
        const spare = (w) => Math.sqrt(Math.max(0.05, 1 - (Math.tan(clamp(leanNow - Math.atan2(w.nr, w.ny), -1, 1)) / w.mu) ** 2)); // grip not used up by leaning
        const keep = clamp((rear.load - M * G * 0.06) / (M * G * 0.1), 0, 1);
        stopF = lerp(stopF, Math.min(stopF, front.mu * front.load * r * 0.8 * keep * spare(front)), help);
        stopR = lerp(stopR, Math.min(stopR, rear.mu * rear.load * r * 0.8 * spare(rear)), help) * (1 - help * 0.9 * fade(0.1, 0.32, Math.abs(this.slide)));
        if (front.rate * r < pace * 0.8) stopF *= 1 - 0.7 * help;
        if (rear.rate * r < pace * 0.75) stopR *= 1 - 0.7 * help;
      }
    }
    // stopped with nothing pressed: a rider holds the brake, on a slope too
    if (help && on && this.gas < 0.02 && this.brake < 0.02 && Math.abs(pace) < 0.7) stopF = stopR = 120 * help;
    if (drag > 0.02) { stopR = drag * M * G * 0.75 * r * (1 - help * 0.92 * fade(0.22, 0.5, Math.abs(this.slide))); push = 0; } // the rear brake alone, as hard as the player likes
    if (!on) {
      // Off the ground the wheel has only the bike to push against: gas lifts the nose, brake drops it.
      stopF = Math.min(stopF, 60);
      const meant = drag > 0.02 || this.brake > 0.02 || sit || (this.airGas && this.gas > 0.2);
      if (sit > 0) push = Math.max(push, 0);
      if (sit < 0) { stopR = Math.max(stopR, 160 * -sit); push = 0; }
      if (!meant && help && this.landing) {
        // nothing asked: use the same trick to meet the ground at its own angle, a touch nose-high on the gas
        const t = Math.max(0.22, this.landing.time), off = nearest(this.landing.pitch + (this.gas > 0.3 ? 0.07 : 0) - nose);
        const need = (off / t - noseUp) * A.elements[0] * 9;
        push = clamp(need, 0, limit) * help + push * (1 - help);
        stopR = clamp(-need, 0, 160) * help;
      }
    }
    rear.drive = push - Math.sign(rear.rate) * coast;
    front.stop = stopF;
    rear.stop = stopR;
  }

  /** Riders look at where they are going to land. */
  look(dt, pace, nose) {
    if (this.grounded) { this.landing = null; this.lookTimer = 0; this.slope = this.slopeUnder(); return; }
    if (this.landing) this.landing.time -= dt;
    if ((this.lookTimer -= dt) > 0) return;
    this.lookTimer = 0.07;
    let { x, z } = this.centre, y = this.pos.y, up = this.vel.y, time = 0;
    const step = 0.05;
    for (let i = 0; i < 60; i++) {
      x += this.vel.x * step; z += this.vel.z * step; up -= G * step; y += up * step; time += step;
      if (y < this.world.rideAt(x, z) + this.spec.wheelR) break;
    }
    const l = Math.hypot(this.vel.x, this.vel.z) || 1, d = this.spec.base * 0.6, ax = (this.vel.x / l) * d, az = (this.vel.z / l) * d;
    this.landing = { time, pitch: Math.atan((this.world.rideAt(x + ax, z + az) - this.world.rideAt(x - ax, z - az)) / (2 * d)) + 0.03 };
  }
  slopeUnder() {
    const d = this.spec.base * 0.5, x = -this.leftFlat.z * d, z = this.leftFlat.x * d;
    return Math.atan((this.world.rideAt(this.pos.x + x, this.pos.z + z) - this.world.rideAt(this.pos.x - x, this.pos.z - z)) / (2 * d));
  }

  // ---------------------------------------------------------------- what the rest of the game looks at
  report(dt) {
    const e = R.makeRotationFromQuaternion(this.quat).elements, flat = Math.hypot(e[0], e[2]) || 1, lx = e[0] / flat, lz = e[2] / flat;
    const [front, rear] = this.wheels, before = this.pitch;
    this.speed = this.vel.x * -lz + this.vel.z * lx;
    this.climb = this.vel.y;
    // where the nose points; standing on end it has no direction, so there the axles tell
    this.heading = Math.atan2(-lz, lx);
    this.heading += nearest(Math.atan2(e[8], e[10]) - this.heading) * clamp((e[8] * e[8] + e[10] * e[10] - 0.25) / 0.35, 0, 1);
    const ground = Math.hypot(this.vel.x, this.vel.z);
    if (ground > 1.5 && this.speed > 0) this.course = Math.atan2(this.vel.x, this.vel.z);
    else if (!this.crashed) this.course += nearest(this.heading - this.course) * Math.min(1, dt * 6);
    this.slide = nearest(this.course - this.heading);
    this.lean = -Math.asin(clamp(e[1], -1, 1));
    this.pitch = Math.asin(clamp(e[9], -1, 1));
    this.turnRate = -(this.w.x * e[1] + this.w.y * e[5] + this.w.z * e[9]);
    if (this.crashed) { this.airTime = 0; return; }

    // tricks
    if (!this.grounded) {
      this.wasAir = this.airTime;
      this.flipped += -this.w.x * dt;
      this.peakWhip = Math.max(this.peakWhip, Math.abs(this.slide), Math.abs(this.lean) * 0.8);
    } else if (this.wasAir) {
      const air = this.wasAir, flips = Math.round(Math.abs(this.flipped) / TAU);
      this.wasAir = 0;
      if (air > 0.25) {
        if (flips) this.events.push({ name: (flips > 1 ? 'DOUBLE ' : '') + (this.flipped > 0 ? 'BACKFLIP' : 'FRONTFLIP'), points: 2000 * flips });
        if (this.peakWhip > 0.4) this.events.push({ name: 'WHIP', points: Math.round(this.peakWhip * 900) });
        if (air > 0.8) this.events.push({ name: `AIR ${air.toFixed(1)}s`, points: Math.round(air * 250) });
        this.events.push({ name: 'LAND', points: 0, impact: clamp((this.hit || 0) * 0.28, 0, 2) });
      }
      this.flipped = this.peakWhip = this.hit = 0;
    } else this.hit = 0;
    if (rear.contact && !front.contact && this.pitch - (this.slope || 0) > 0.2) this.wheelie += dt;
    else if (front.contact || this.airTime > 0.4) {
      if (this.wheelie > 1) this.events.push({ name: `WHEELIE ${this.wheelie.toFixed(1)}s`, points: Math.round(this.wheelie * 200) });
      this.wheelie = 0;
    }

    // coming off
    const why = this.failed ? 'broke' : this.struck === 'tail' ? 'looped out' : this.struck ? 'went down' : this.grounded && (Math.abs(this.lean) > 1.22 || this.speed < -4) ? 'lost grip' : '';
    if (why) this.crash(why);
  }

  crash(why) {
    if (this.crashed) return;
    if (this.failed) { this.failed = false; this.vel.set(0, 0, 0); this.L.set(0, 0, 0); this.w.set(0, 0, 0); }
    // the rider lets go: from here the bike tumbles by itself, with the speed and spin it had
    v1.copy(this.w).applyQuaternion(this.quat);
    const bike = v2.set(0, this.spec.bikeY, 0).applyQuaternion(this.quat);
    this.vel.add(v3.crossVectors(v1, v3.copy(bike).add(this.pos).sub(this.centre)));
    this.centre.copy(this.pos).add(bike);
    this.crashed = true;
    this.struck = null;
    this.foot = this.calm = this.even = this.wheelie = 0;
    for (const o of [this.body, this.bodyV, this.twistV]) o.set(0, 0, 0);
    this.measure();
    v2.copy(this.w).applyMatrix3(A);
    v2.x += this.iw * (this.wheels[0].rate + this.wheels[1].rate);
    this.L.copy(v2).applyQuaternion(this.quat);
    this.events.push({ name: 'WIPEOUT', points: 0, crash: true, why });
  }
}
