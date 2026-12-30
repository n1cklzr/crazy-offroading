// The bikes. Not a loose rigid body: a bike is ridden, so its state is what a rider controls - speed, direction of
// travel, lean, slide and pitch - each with its own smooth motion. Forward is +Z, up is +Y, right is -X at rest.
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';

const G = 14; // heavier than real gravity so jumps feel weighty rather than floaty
const TAU = Math.PI * 2;
const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const nearest = (angle) => angle - Math.round(angle / TAU) * TAU;
const turnY = new THREE.Quaternion(), turnX = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

/**
 * What the track does just ahead: `curve` is how sharply it bends (1/m) and `off` the angle to it, both + to the right.
 * `help` (0 to 1) is how much of the bend the bike takes by itself. Null when riding across or away from the track.
 */
export function guideTo(v, world, s, help = 0.7) {
  const pace = Math.abs(v.speed), at = world.pointAt(s + 2 + pace * 0.22);
  const off = nearest(v.course - Math.atan2(at.tan.x, at.tan.z)), out = Math.hypot(at.pos.x - v.pos.x, at.pos.z - v.pos.z) - (2 + pace * 0.22);
  if (!help || v.speed < 1 || Math.abs(off) > 0.9 || out > 9) return null;
  return { curve: world.curveAt(s + 1 + pace * 0.2), off, help: help * (1 - Math.max(0, Math.abs(off) - 0.5) / 0.4) };
}

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec;
    this.world = world;
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.wheels = [1, -1].map((side) => ({
      front: side > 0, side, comp: 0, contact: false, spin: 0, slip: 0, mud: 0, ground: new THREE.Vector3(), floor: 0,
    }));
    this.reset(0);
  }

  reset(s, lateral = 0) {
    const { pos, tan } = this.world.pointAt(s, lateral);
    this.course = Math.atan2(tan.x, tan.z); // direction of travel
    this.speed = 0;        // along the course, level with the ground
    this.climb = 0;        // vertical speed
    this.bar = 0;          // what the rider asks for, smoothed: -1 left to 1 right
    this.ask = 0;          // the corner the bike is set up for, m/s² to the right
    this.turnRate = 0;     // how fast it is going round, + right
    this.held = this.side = 0; // how long the bars have been turned, and which way
    this.bank = 0;         // lean into the turn, + right
    this.bankRate = 0;
    this.slide = 0;        // how far the nose points inside the line of travel, + right
    this.slideRate = 0;
    this.pitch = 0;        // + nose up; keeps counting through flips
    this.pitchRate = 0;
    this.hold = 1;         // how much the tyres can do; fades just after they leave the ground
    this.pushX = this.pushZ = 0; // shoved by another bike
    this.steer = 0;        // angle of the handlebars
    this.lean = 0;         // bank as the model wants it, + left
    this.brake = 0;
    this.airTime = 0;
    this.landing = 0;      // slope of the ground where a jump will come down
    this.lookTimer = 0;
    this.wheelie = 0;      // seconds on the back wheel
    this.spinAccum = 0;
    this.whip = 0;         // bike thrown sideways in the air
    this.peakWhip = 0;
    this.crashed = false;
    this.boost = 1;
    this.events = [];
    this.pos.copy(pos);
    const b = this.spec.base / 2, sin = Math.sin(this.course), cos = Math.cos(this.course);
    const front = this.world.rideAt(pos.x + sin * b, pos.z + cos * b), rear = this.world.rideAt(pos.x - sin * b, pos.z - cos * b);
    this.wheels[0].floor = front;
    this.wheels[1].floor = rear;
    this.pitch = Math.asin(clamp((front - rear) / this.spec.base, -0.9, 0.9));
    this.pos.y = (front + rear) / 2 + this.spec.wheelR + this.spec.rest * 0.5 - G / this.stiff;
    this.place(0, {});
  }

  get stiff() { return G / (this.spec.rest * 0.42); } // sits 42% into its travel
  get grounded() { return this.wheels[0].contact || this.wheels[1].contact; }

  /** Knocked sideways, by another bike. */
  shove(x, z) {
    this.pos.x += x;
    this.pos.z += z;
    this.pushX = clamp(this.pushX + x * 5, -4, 4);
    this.pushZ = clamp(this.pushZ + z * 5, -4, 4);
  }
  halt() { this.speed = this.pushX = this.pushZ = 0; }

  step(dt, input) {
    if (this.crashed) { this.fall(dt); return; }
    const s = this.spec, world = this.world, b = s.base / 2, [front, rear] = this.wheels;
    const gas = input.throttle || 0, brakes = input.brake || 0, sit = input.lean || 0; // sit: +1 leans back
    const wanted = clamp(input.steer || 0, -1, 1);
    // a tap is a small correction, a held turn builds to everything the tyres have
    this.held = wanted && wanted * this.side >= 0 ? Math.min(1, this.held + dt / 0.45) : 0;
    this.side = Math.sign(wanted);
    this.bar = ease(this.bar, this.side * Math.min(Math.abs(wanted), 0.5 + 0.5 * this.held), wanted * this.bar < 0 ? 14 : 11, dt);
    this.brake = input.parked ? 0 : brakes; // for the levers
    const boosting = input.boost && this.boost > 0.02 && gas > 0;
    this.boosting = boosting;
    this.boost = clamp(this.boost + (boosting ? -0.35 : 0.08) * dt, 0, 1);

    // ---- the ground under each wheel ----
    const sin = Math.sin(this.course), cos = Math.cos(this.course), wasAir = this.airTime;
    const reach = b * Math.cos(this.pitch), rise = b * Math.sin(this.pitch), upright = Math.cos(this.pitch) > 0.25;
    const push = [0, 0], floorRate = [0, 0];
    this.wheels.forEach((w, i) => {
      const floor = world.rideAt(this.pos.x + sin * reach * w.side, this.pos.z + cos * reach * w.side);
      floorRate[i] = clamp((floor - w.floor) / dt, -30, 30);
      w.floor = floor;
      const hang = this.pos.y + rise * w.side - s.rest * 0.5, comp = floor + s.wheelR - hang; // how far the spring is pressed
      const rate = floorRate[i] - (this.climb + reach * this.pitchRate * w.side);
      w.contact = upright && comp > 0;
      if (!w.contact) return;
      const k = this.stiff, damp = 2 * Math.sqrt(k) * (rate > 0 ? 0.75 : 1.25); // slow rebound: it lands and stays down
      push[i] = clamp(k * comp + damp * rate + (comp > s.rest ? (comp - s.rest) * k * 6 : 0), 0, G * 9);
    });
    const contacts = front.contact + rear.contact;
    this.airTime = contacts ? 0 : this.airTime + dt;
    this.hold = contacts ? ease(this.hold, 1, 30, dt) : Math.max(0, this.hold - dt * 5);
    const slope = contacts || this.hold > 0 ? clamp((front.floor - rear.floor) / (2 * Math.max(0.2, reach)), -1.2, 1.2) : 0;
    const mud = world.mudAt(this.pos.x, this.pos.z), wild = 1 - world.trackAt(this.pos.x, this.pos.z);

    // ---- height and pitch ----
    if (contacts && wasAir > 0.05) this.touchDown(wasAir, slope);
    const lifting = sit > 0 && rear.contact && gas > 0 && upright;
    if (lifting) {
      // the rider holds the balance point and the back wheel carries everything
      let y = this.pos.y - rise, up = this.climb - reach * this.pitchRate;
      const goal = Math.atan(slope) + 0.4 + 0.36 * sit;
      this.pitchRate = ease(this.pitchRate, clamp((goal - this.pitch) * 5, -2.5, 3), 30, dt);
      up += (push[1] - G) * dt;
      y += up * dt;
      this.pitch += this.pitchRate * dt;
      this.pos.y = y + b * Math.sin(this.pitch);
      this.climb = up + b * Math.cos(this.pitch) * this.pitchRate;
    } else if (contacts) {
      // each end of the bike rides its own spring; power squats the back, brakes dive the front
      const shift = clamp((this.pull || 0) * 0.16, -2.6, 2.2) - (sit < 0 ? 5 : 0);
      const y = [this.pos.y + rise, this.pos.y - rise], up = [this.climb + reach * this.pitchRate, this.climb - reach * this.pitchRate];
      if (contacts === 1) {
        // one wheel down: the rider's weight brings the other one down too, firmly if it is the back
        const tilt = this.pitch - Math.atan(slope), settle = (-tilt * (tilt < 0 ? 45 : 8) - this.pitchRate * (tilt < 0 ? 11 : 3)) * b * dt;
        up[0] += settle;
        up[1] -= settle;
      }
      for (let i = 0; i < 2; i++) {
        up[i] += (push[i] - G + (i ? -shift : shift)) * dt;
        y[i] += up[i] * dt;
        // out of travel: the ground carries it, and nothing springs back
        const least = this.wheels[i].floor + s.wheelR - s.rest * 0.8;
        if (upright && y[i] < least) { y[i] = least; up[i] = Math.max(up[i], floorRate[i]); }
      }
      this.pos.y = (y[0] + y[1]) / 2;
      this.climb = (up[0] + up[1]) / 2;
      this.pitch = Math.asin(clamp((y[0] - y[1]) / s.base, -0.97, 0.97));
      this.pitchRate = clamp((up[0] - up[1]) / (s.base * Math.max(0.3, Math.cos(this.pitch))), -6, 6);
    } else {
      this.climb -= G * dt;
      this.pos.y += this.climb * dt;
      this.fly(dt, sit, sin, cos);
    }
    this.pos.y = Math.max(this.pos.y, world.rideAt(this.pos.x, this.pos.z) + s.wheelR * 0.4);

    // ---- power, brakes, hills ----
    const pace = Math.abs(this.speed);
    const top = s.top * (boosting ? 1.22 : 1) * (1 - mud * 0.2) * (1 - wild * 0.3);
    let pull = 0;
    if (rear.contact) {
      if (gas > 0) pull += s.pull * gas * (boosting ? 1.45 : 1) * (1 - mud * 0.15) * (this.speed < 0 ? 1 : 1 - (this.speed / top) ** 2);
      else pull -= clamp(this.speed * 2, -2.2, 2.2); // rolls to a stop on its own
    }
    if (contacts) {
      if (brakes > 0) {
        if (this.speed > 0.5) pull -= Math.min(15 * brakes * (1 - mud * 0.2) * (1 - Math.min(0.45, Math.abs(this.slide))), this.speed / dt);
        else if (!input.parked && this.speed > -5) pull -= 5 * brakes;
        else if (input.parked) pull -= this.speed / dt;
      }
      pull -= (G * 0.75 * slope) / (1 + slope * slope) + this.speed * (0.02 + mud * 0.06);
      if (input.parked) pull -= this.speed * 10;
    }
    this.pull = pull;

    // ---- turning: ask for a corner, lean into it, and the lean carries the bike round ----
    const side = Math.sign(this.bar);
    const right = [-cos, sin]; // unit vector to the rider's right
    const camber = (world.rideAt(this.pos.x + right[0] * 0.7, this.pos.z + right[1] * 0.7) - world.rideAt(this.pos.x - right[0] * 0.7, this.pos.z - right[1] * 0.7)) / 1.4;
    const support = clamp(-camber * side, -0.25, 0.7) * G; // a berm holds the bike up; an off-camber corner lets go sooner
    const digIn = 1 + Math.min(0.25, Math.abs(this.slide) * 0.5); // a slide turns tighter
    const grip = (s.grip * (1 - mud * 0.2) + support) * digIn * (lifting ? 0.45 : 1);
    // Steering moves the bike off the line; the line itself already bends with the track. Without that a player has to
    // pump the bars all the way round every corner, and the bike never settles.
    const g = this.speed > 0 && input.guide;
    let ask = this.bar * Math.min(g ? s.turn * (1 - 0.35 * g.help) : s.grip, (pace * pace) / s.circle);
    if (g) {
      ask += g.curve * pace * pace * g.help;
      ask += clamp(g.off * 1.5, -0.35, 0.35) * pace * g.help * (1 - Math.min(1, Math.abs(this.bar) * 2)); // let go and it straightens up
    }
    // arriving too fast for the corner: the front pushes wide and that eats speed until the tyres bite
    const over = clamp(Math.abs(ask) / grip - 1, 0, 1.2) * this.hold;
    ask = clamp(ask, -grip, grip);
    this.ask = ease(this.ask, ask, 18, dt);
    // the weight of bike and rider has to be tipped in and picked up again
    const flick = s.flick * (this.hold > 0 ? 1 : 0.5), leanGoal = Math.atan(this.ask / G) * this.hold;
    this.bankRate += ((leanGoal - this.bank) * flick * flick - this.bankRate * 1.8 * flick) * dt;
    this.bank += this.bankRate * dt;
    // a slope pulls the bike down it: that is what carries it round a berm
    const corner = (lerp(this.ask, G * Math.tan(this.bank), 0.6 * clamp((pace - 4) / 8, 0, 1)) - clamp(camber, -0.6, 0.6) * G * 0.45) * this.hold; // sideways acceleration
    const turn = corner / (Math.max(pace, 1.5) * (this.speed < 0 ? -1 : 1)) + (this.hold > 0 ? 0 : this.bar * 0.3);
    this.turnRate = turn;
    this.course = nearest(this.course - turn * dt);
    // hard corners cost speed, so holding the gas and turning settles at a pace the corner can take
    pull -= (s.scrub * (corner / s.grip) ** 2 + over * 15) * clamp((pace - 6) / 8, 0, 1) * this.hold;

    // ---- slides: always an angle that is held, never a spin ----
    const moving = clamp((pace - 4) / 6, 0, 1);
    const loose = 0.07 + gas * 0.05 + mud * 0.12 + (this.speed > 3 ? brakes * 0.5 : 0) + (boosting ? 0.2 : 0);
    const slideGoal = contacts ? this.bar * moving * Math.min(0.62, loose) : this.slide * 0.6, quick = Math.abs(slideGoal) > Math.abs(this.slide) ? 8 : 12;
    this.slideRate += ((slideGoal - this.slide) * quick * quick - this.slideRate * 2 * quick) * dt;
    this.slide += this.slideRate * dt;
    pull -= Math.max(0, Math.abs(this.slide) - 0.12) * this.speed * 0.55 * this.hold;

    this.speed += pull * dt;
    if (!gas && !brakes && Math.abs(this.speed) < 0.05) this.speed = 0;
    this.pushX = ease(this.pushX, 0, 5, dt);
    this.pushZ = ease(this.pushZ, 0, 5, dt);
    this.vel.set(sin * this.speed + this.pushX, this.climb, cos * this.speed + this.pushZ);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // whip: the bike is thrown sideways under the rider and pulled back on release
    const throwIt = !contacts && this.airTime > 0.25 ? wanted : 0;
    this.whip = ease(this.whip, throwIt, throwIt ? 4 : 9, dt);
    this.peakWhip = Math.max(this.peakWhip, Math.abs(this.whip));

    this.lean = -this.bank * 0.92;
    // bars: turned in at a crawl, nearly straight at speed, opposite lock in a slide
    this.steer = ease(this.steer, clamp(this.bar * s.steer / (1 + pace * 0.16) - this.slide * 0.9, -0.7, 0.7), 14, dt);
    this.place(dt, input);
    this.score(dt, contacts, slope);
  }

  /** In the air: lean to spin it, let go and it lines itself up with the ground it is about to meet. */
  fly(dt, sit, sin, cos) {
    if ((this.lookTimer -= dt) <= 0) {
      this.lookTimer = 0.08;
      let { x, y, z } = this.pos, up = this.climb;
      for (let i = 0; i < 30; i++) {
        x += sin * this.speed * 0.08; z += cos * this.speed * 0.08; y += up * 0.08; up -= G * 0.08;
        if (y < this.world.rideAt(x, z) + this.spec.wheelR) break;
      }
      const d = this.spec.base * 0.7;
      this.landing = Math.atan((this.world.rideAt(x + sin * d, z + cos * d) - this.world.rideAt(x - sin * d, z - cos * d)) / (2 * d));
    }
    if (sit) {
      this.pitchRate += sit * 7.5 * dt;
      this.pitchRate = clamp(this.pitchRate, -6, 6);
    } else {
      const off = nearest(this.landing + 0.05 - this.pitch), k = clamp(this.airTime * 40, 6, 22);
      this.pitchRate += (off * k - this.pitchRate * 2 * Math.sqrt(k)) * dt;
    }
    this.pitch += this.pitchRate * dt;
    this.spinAccum += this.pitchRate * dt;
  }

  touchDown(air, slope) {
    const off = Math.abs(nearest(this.pitch - Math.atan(slope)));
    if (off > 1.15 && air > 0.25) this.crash('bad angle');
    else if (air > 0.25) {
      const flips = Math.round(Math.abs(this.spinAccum) / TAU);
      if (flips) this.events.push({ name: (flips > 1 ? 'DOUBLE ' : '') + (this.spinAccum > 0 ? 'BACKFLIP' : 'FRONTFLIP'), points: 2000 * flips });
      if (this.peakWhip > 0.6) this.events.push({ name: 'WHIP', points: Math.round(400 * this.peakWhip + air * 200) });
      if (air > 0.8) this.events.push({ name: `AIR ${air.toFixed(1)}s`, points: Math.round(air * 250) });
      this.events.push({ name: 'LAND', points: 0, impact: air });
      // landing crossed up turns into a slide
      this.slide += this.whip * 0.5;
      this.whip *= 0.4;
    }
    this.pitch = nearest(this.pitch);
    this.spinAccum = this.peakWhip = 0;
  }

  /** Puts the bike where its state says, and lets each wheel follow every bump of the real surface. */
  place(dt, input) {
    const s = this.spec, heading = this.course - this.slide;
    this.quat.copy(turnY.setFromAxisAngle(Y, heading)).multiply(turnX.setFromAxisAngle(X, -this.pitch));
    const sin = Math.sin(heading), cos = Math.cos(heading), reach = (s.base / 2) * Math.cos(this.pitch), rise = (s.base / 2) * Math.sin(this.pitch);
    const pace = Math.abs(this.speed), gas = input.throttle || 0;
    for (const w of this.wheels) {
      const x = this.pos.x + sin * reach * w.side, z = this.pos.z + cos * reach * w.side, y = this.world.heightAt(x, z);
      w.ground.set(x, y, z);
      const touch = clamp(y + s.wheelR - (this.pos.y + rise * w.side - s.rest * 0.5), 0, s.rest * 1.1);
      w.comp = dt ? ease(w.comp, touch, 45, dt) : touch;
      if (!w.contact) {
        w.slip *= 0.95;
        w.spin += ((gas && !w.front ? s.top : this.speed) / s.wheelR) * dt;
        continue;
      }
      w.mud = this.world.mudAt(x, z);
      const spinning = !w.front && gas ? w.mud * 0.8 + Math.max(0, 1 - pace / 9) * 0.7 : 0;
      w.slip = clamp(Math.abs(this.slide) * (w.front ? 0.5 : 2.2) * clamp(pace / 8, 0, 1) + Math.abs(this.bank) * pace * 0.012 + spinning, 0, 1);
      w.spin += (this.speed / s.wheelR + (w.front ? 0 : w.slip * gas * 18)) * dt;
      if (pace > 1.5) this.world.dig(x, z, dt * 0.5 * (0.4 + w.slip));
    }
  }

  score(dt, contacts, slope) {
    const [front, rear] = this.wheels;
    if (rear.contact && !front.contact && this.pitch - Math.atan(slope) > 0.3) this.wheelie += dt;
    else if (front.contact || !contacts) {
      if (this.wheelie > 1) this.events.push({ name: `WHEELIE ${this.wheelie.toFixed(1)}s`, points: Math.round(this.wheelie * 150) });
      this.wheelie = 0;
    }
    const flat = Math.cos(this.pitch), gap = this.pos.y - this.world.rideAt(this.pos.x, this.pos.z);
    if (flat < 0.2 && gap < this.spec.wheelR + 0.75) this.crash('upside down');
  }

  /** After a wipeout: the bike drops, falls on its side and slides to a stop. */
  fall(dt) {
    const sin = Math.sin(this.course), cos = Math.cos(this.course);
    this.speed = Math.max(0, Math.abs(this.speed) - 13 * dt) * Math.sign(this.speed);
    this.climb -= G * dt;
    this.pos.x += sin * this.speed * dt;
    this.pos.z += cos * this.speed * dt;
    this.pos.y += this.climb * dt;
    const least = this.world.rideAt(this.pos.x, this.pos.z) + this.spec.wheelR - this.spec.rest * 0.2, down = this.pos.y <= least;
    if (down) { this.pos.y = least; this.climb = Math.max(0, -this.climb * 0.25); }
    for (const w of this.wheels) { w.contact = false; w.slip = 0; }
    this.bank = ease(this.bank, 1.42 * (Math.sign(this.bank) || 1), down ? 7 : 2, dt);
    this.pitch = ease(nearest(this.pitch), 0, down ? 6 : 1.5, dt);
    this.slide += (this.speed / 14) * 3 * dt; // spins round as it slides
    this.whip = ease(this.whip, 0, 6, dt);
    this.lean = -this.bank;
    this.airTime = this.pull = 0;
    this.vel.set(sin * this.speed, this.climb, cos * this.speed);
    this.place(dt, {});
  }

  crash(why) {
    if (this.crashed) return;
    this.crashed = true;
    this.wheelie = 0;
    this.events.push({ name: 'WIPEOUT', points: 0, crash: true, why });
  }
}
