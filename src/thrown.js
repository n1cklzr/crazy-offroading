// A rider who has come off: they leave with the speed the bike had, fall, bounce and slide to a stop.
import * as THREE from 'three';
import { G } from './vehicle.js';

const BODY = 0.55; // hips to pegs, where the middle of the body is on the model
const at = new THREE.Vector3(), swing = new THREE.Quaternion(), axis = new THREE.Vector3(), off = new THREE.Vector3();

/** Takes the rider of `model` off the bike `v`. `update(dt, world)` moves them; `end()` puts them back on. */
export function throwRider(scene, model, v) {
  const rider = model.rider;
  scene.attach(rider);
  const vel = v.vel.clone(), spin = v.w.clone().applyQuaternion(v.quat);
  at.set(0, BODY, 0).applyQuaternion(rider.quaternion);
  vel.add(axis.crossVectors(spin, at)); // whatever the bike was doing at the seat
  vel.y = Math.max(vel.y, 0.5) + 1.2;
  spin.multiplyScalar(0.6).clampLength(1.5, 7);
  const centre = rider.position.clone().add(at);
  return {
    update(dt, world) {
      for (let left = dt; left > 1e-5; left -= 1 / 90) {
        const step = Math.min(left, 1 / 90);
        vel.y -= G * step;
        centre.addScaledVector(vel, step);
        const low = world.heightAt(centre.x, centre.z) + 0.24;
        if (centre.y < low) {
          centre.y = low;
          if (vel.y < 0) vel.y *= -0.22;
          // sliding on dirt costs speed; what is left makes them roll over
          const pace = Math.hypot(vel.x, vel.z), slow = pace > 0.05 ? Math.max(0, 1 - (0.75 * G * step) / pace) : 0;
          vel.x *= slow; vel.z *= slow;
          spin.lerp(axis.set(vel.z, 0, -vel.x).multiplyScalar(0.9), Math.min(1, step * 9));
          if (pace < 1.2) spin.multiplyScalar(Math.max(0, 1 - step * 8));
        }
        const rate = spin.length();
        if (rate > 1e-3) rider.quaternion.premultiply(swing.setFromAxisAngle(axis.copy(spin).divideScalar(rate), rate * step));
      }
      rider.position.copy(centre).sub(off.set(0, BODY, 0).applyQuaternion(rider.quaternion));
    },
    end() {
      model.body.add(rider);
      rider.position.set(0, 0, 0);
      rider.rotation.set(0, 0, 0);
    },
  };
}
