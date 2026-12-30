// Flying mud, smoke and the splatter that lands on the camera lens.
import * as THREE from 'three';
import { texture, uv, uniform, instancedDynamicBufferAttribute, positionView, smoothstep } from 'three/tsl';

function blobTexture(soft) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (soft) {
    // many faint puffs make a ragged cloud instead of a clean disc
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 7, d = Math.random() * 18, r = 5 + Math.random() * 9;
      const x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,.28)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
  } else {
    // jagged clod
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * 6.283, r = 10 + Math.random() * 20;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

function createParticles(scene, { max, soft, gravity, opacity }) {
  const pos = new Float32Array(max * 3), color = new Float32Array(max * 3);
  const size = new Float32Array(max), alpha = new Float32Array(max);
  const vel = new Float32Array(max * 3), life = new Float32Array(max), span = new Float32Array(max);
  const attrs = [[pos, 3], [color, 3], [size, 1], [alpha, 1]].map(([array, n]) => {
    const a = new THREE.InstancedBufferAttribute(array, n);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  });
  const [posA, colorA, sizeA, alphaA] = attrs;
  // world size -> the pixel units a sprite point expects
  const perspective = uniform(1.6);
  const material = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, sizeAttenuation: true });
  material.fog = false;
  material.positionNode = instancedDynamicBufferAttribute(posA, 'vec3');
  material.sizeNode = instancedDynamicBufferAttribute(sizeA, 'float').mul(perspective);
  material.colorNode = instancedDynamicBufferAttribute(colorA, 'vec3');
  material.opacityNode = texture(blobTexture(soft), uv()).a.mul(instancedDynamicBufferAttribute(alphaA, 'float'))
    .mul(smoothstep(soft ? 1.2 : 0.7, soft ? 4 : 1.8, positionView.z.negate())); // nothing pops up right in front of the lens
  material.alphaTest = 0.03;
  const points = new THREE.Sprite(material);
  points.count = max;
  points.frustumCulled = false;
  scene.add(points);
  let next = 0;
  return {
    setFov(fov) { perspective.value = 1 / Math.tan((fov * Math.PI) / 360); },
    emit(x, y, z, vx, vy, vz, sz, seconds, c) {
      const i = next;
      next = (next + 1) % max;
      pos.set([x, y, z], i * 3);
      vel.set([vx, vy, vz], i * 3);
      color.set([c.r, c.g, c.b], i * 3);
      size[i] = sz;
      life[i] = span[i] = seconds;
    },
    update(dt, heightAt) {
      for (let i = 0; i < max; i++) {
        if (life[i] <= 0) { alpha[i] = 0; continue; }
        life[i] -= dt;
        const k = i * 3;
        vel[k + 1] -= gravity * dt;
        pos[k] += vel[k] * dt;
        pos[k + 1] += vel[k + 1] * dt;
        pos[k + 2] += vel[k + 2] * dt;
        if (soft) size[i] += dt * 2.2;
        else if (vel[k + 1] < 0 && pos[k + 1] < heightAt(pos[k], pos[k + 2])) life[i] = 0;
        alpha[i] = opacity * Math.max(0, Math.min(1, (life[i] / span[i]) * (soft ? 1 : 3)));
      }
      for (const a of attrs) a.needsUpdate = true;
    },
    clear() { life.fill(0); },
  };
}

export function createEffects(scene, lensCanvas) {
  const clods = createParticles(scene, { max: 3200, soft: false, gravity: 9.81, opacity: 1 });
  const haze = createParticles(scene, { max: 700, soft: true, gravity: -0.6, opacity: 0.34 });
  const lens = lensCanvas.getContext('2d');
  const drops = [];
  let clean = false; // nothing on the lens, so nothing to draw
  const mudColors = [new THREE.Color(0x2b1a0b), new THREE.Color(0x3d2712), new THREE.Color(0x1d1107), new THREE.Color(0x4a3018)];
  const dust = new THREE.Color(0x8a6a4a);
  const R = Math.random;

  function splat(strength) {
    const w = lensCanvas.width, h = lensCanvas.height;
    // keep the centre of the view readable: drops favour the edges
    const edge = R() < 0.5;
    const x = edge ? (R() < 0.5 ? R() * 0.22 : 1 - R() * 0.22) * w : R() * w;
    const y = edge ? R() * h : (R() < 0.3 ? R() * 0.2 : 0.62 + R() * 0.38) * h;
    const radius = (0.003 + R() * R() * 0.02 * strength) * h;
    const blob = (cx, cy, r) => Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * 6.283, k = r * (0.65 + R() * 0.75);
      return [cx + Math.cos(a) * k, cy + Math.sin(a) * k * 1.15];
    });
    const parts = [blob(0, 0, radius)];
    const fling = Math.atan2(y - h / 2, x - w / 2); // streaks fly outwards from the centre
    for (let i = 1; i < 9; i++) {
      const a = fling + (R() - 0.5) * 1.1, d = radius * (1 + R() * 3.2);
      parts.push(blob(Math.cos(a) * d, Math.sin(a) * d, radius * (0.08 + R() * 0.26)));
    }
    drops.push({ x, y, parts, life: 1.6 + R() * 2, max: 3, run: R() * 14 });
    if (drops.length > 90) drops.shift();
  }

  return {
    clear() { clods.clear(); haze.clear(); drops.length = 0; },
    setFov(fov) { clods.setFov(fov); haze.setFov(fov); },
    wipe() { drops.length = 0; },
    burst(x, y, z, strength, isPlayer) {
      for (let i = 0; i < 90 * strength; i++) {
        clods.emit(x + (R() - 0.5) * 2, y + 0.1, z + (R() - 0.5) * 2, (R() - 0.5) * 10, R() * 7, (R() - 0.5) * 10,
          0.03 + R() * R() * 0.14, 0.5 + R(), mudColors[(R() * 4) | 0]);
      }
      if (isPlayer) for (let i = 0; i < 6 * strength; i++) splat(strength);
    },
    /** Roost from every slipping wheel. */
    fromVehicle(v, dt, isPlayer, quality) {
      const speed = v.vel.length();
      const fx = 2 * (v.quat.x * v.quat.z + v.quat.w * v.quat.y);
      const fz = 1 - 2 * (v.quat.x * v.quat.x + v.quat.y * v.quat.y);
      for (const w of v.wheels) {
        if (!w.contact) continue;
        const power = Math.min(1.5, w.slip * 1.4 + (speed / 30) * (0.25 + w.mud));
        if (power < 0.12) continue;
        let want = power * dt * 130 * (0.35 + w.mud * 1.4) * quality;
        while (want > R()) {
          want--;
          const back = -(2 + R() * (4 + w.slip * 9));
          clods.emit(
            w.ground.x + (R() - 0.5) * 0.5, w.ground.y + 0.15, w.ground.z + (R() - 0.5) * 0.5,
            v.vel.x * 0.45 + fx * back + (R() - 0.5) * 3.5, 1.5 + R() * (3 + power * 4), v.vel.z * 0.45 + fz * back + (R() - 0.5) * 3.5,
            0.02 + R() * R() * 0.075 * (0.6 + w.mud), 0.5 + R() * 0.8, mudColors[(R() * 4) | 0]);
        }
        if (R() < power * dt * 9 * quality) {
          haze.emit(w.ground.x, w.ground.y + 0.3, w.ground.z, v.vel.x * 0.2, 0.5 + R(), v.vel.z * 0.2, 0.8, 0.9 + R(), dust);
        }
        if (isPlayer && !w.front && w.mud > 0.35 && speed > 6 && R() < dt * 9 * w.mud * 0.5) splat(0.8 + w.mud);
      }
    },
    update(dt, heightAt) {
      clods.update(dt, heightAt);
      haze.update(dt, heightAt);
      if (!drops.length && clean) return;
      clean = !drops.length;
      const w = lensCanvas.width, h = lensCanvas.height;
      lens.clearRect(0, 0, w, h);
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt;
        d.y += d.run * dt;
        if (d.life <= 0) { drops.splice(i, 1); continue; }
        lens.fillStyle = `rgba(42,26,12,${Math.min(0.8, d.life / 1.4)})`;
        lens.beginPath();
        for (const part of d.parts) {
          part.forEach(([px, py], n) => (n ? lens.lineTo(d.x + px, d.y + py) : lens.moveTo(d.x + px, d.y + py)));
          lens.closePath();
        }
        lens.fill();
      }
    },
  };
}
