// The other riders. They sit on the same simulated bikes as the player and use the same controls, so they slide, bounce,
// jump and fall for the same reasons.
import { clamp, lerp } from './noise.js';
import { TRACK_WIDTH } from './world.js';
import { makeVehicle } from './models.js';
import { VEHICLES } from './specs.js';
import { Vehicle } from './vehicle.js';
import { autopilot } from './autopilot.js';

const NAMES = ['REAPER', 'MUDFOOT', 'KAT-5', 'DIESEL', 'ZIGGY'];
const COLORS = [0x26262b, 0xb91c1c, 0x0f766e, 0x3b2a86, 0xd9dce0];
const KEYS = Object.keys(VEHICLES);

/** The same bike with motors matched to what the player rides, so that riding decides the race. */
function match(spec, player) {
  const own = VEHICLES[spec.model], k = (own.mass + own.rider) / (player.mass + player.rider);
  Object.assign(spec, { top: player.top, power: player.power * k, torque: (player.torque / player.wheelR) * own.wheelR * k });
}

export function createRivals(scene, world) {
  return NAMES.map((name, i) => {
    const spec = { ...VEHICLES[KEYS[(i + 1) % KEYS.length]] };
    const model = makeVehicle(spec, { riderColor: COLORS[i], detailed: false });
    scene.add(model.root);
    const v = new Vehicle(spec, world);
    const row = Math.floor(i / 2), place = row === 2 ? 4.4 : (i % 2 ? 1 : -1) * 2.7;
    const rival = {
      name, model, v,
      skill: 0.8 + i * 0.05,
      s: 0, total: 0, lateral: 0, finished: 0, down: 0, still: 0,
      get pos() { return v.pos; },
      matchTo(player) { match(spec, player); },
      reset() {
        this.total = -6 - row * 7 + 3;
        this.s = world.wrap(this.total);
        this.lateral = this.line = place;
        this.finished = this.down = this.still = 0;
        v.reset(this.s, place);
        v.events.length = 0;
        model.dirty(0);
      },
      /** Back on the bike, on the track, from a standstill. */
      remount() {
        v.reset(this.s, clamp(this.lateral, -3, 3));
        this.down = this.still = 0;
      },
      step(dt, racing, playerTotal, playerSide = 0) {
        if (!racing) { v.step(dt, { parked: true }); return; }
        const gap = clamp((playerTotal - this.total) / 70, -1, 1); // the pack waits for a slow player and chases a fast one
        this.line = lerp(this.line, Math.sin(this.total * 0.021 + i * 1.7) * TRACK_WIDTH * 0.2, Math.min(1, dt * 0.4));
        // close behind or alongside the player: take the other side of the track instead of riding up their back
        const near = playerTotal - this.total, room = this.lateral - playerSide, close = near > -4 && near < 14 && Math.abs(room) < 2.6;
        const goal = close ? playerSide + (Math.abs(playerSide) > TRACK_WIDTH * 0.2 ? -Math.sign(playerSide) : Math.sign(room || 1)) * 2.8 : this.line;
        if (v.grounded) this.lateral = clamp(this.lateral + clamp(goal - this.lateral, -1, 1) * 1.6 * dt, -TRACK_WIDTH * 0.36, TRACK_WIDTH * 0.36);

        const input = autopilot(v, world, this.s, { lateral: this.lateral, push: 0.5 + this.skill * 0.12 + gap * 0.06 });
        let most = spec.top * (this.skill + gap * 0.14);
        if (close && near > 0 && near < 5) most = Math.min(most, v.speed - 0.5);
        input.throttle = Math.min(input.throttle, clamp((most - v.speed) * 0.8, 0, 1));
        v.step(dt, input);

        const p = world.project(v.pos.x, v.pos.z, this.s);
        this.total += world.delta(p.s, this.s);
        this.s = p.s;
        this.still = Math.abs(v.speed) < 1 && !v.crashed ? this.still + dt : 0;
        this.down = v.crashed || p.offset > TRACK_WIDTH ? this.down + dt : 0;
        if (this.down > 2 || this.still > 3) this.remount();
      },
    };
    rival.reset();
    return rival;
  });
}
