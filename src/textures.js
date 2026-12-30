// Repeating surface maps, all generated: nothing is downloaded.
import * as THREE from 'three';
import { rng, clamp, smooth } from './noise.js';

const S = 512;
const wrap = (v) => ((v % S) + S) % S;

/** Repeating value noise: `cells` lattice cells across the tile, doubling each octave. */
function noiseField(random, cells, octaves, falloff = 0.55) {
  const out = new Float32Array(S * S);
  for (let o = 0, weight = 1; o < octaves && cells <= S / 2; o++, cells *= 2, weight *= falloff) {
    const grid = Float32Array.from({ length: cells * cells }, random), size = S / cells;
    for (let y = 0; y < S; y++) {
      const gy = y / size, y0 = gy | 0, fy = gy - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % cells;
      for (let x = 0; x < S; x++) {
        const gx = x / size, x0 = gx | 0, fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cells;
        const a = grid[y0 * cells + x0] * (1 - sx) + grid[y0 * cells + x1] * sx, b = grid[y1 * cells + x0] * (1 - sx) + grid[y1 * cells + x1] * sx;
        out[y * S + x] += (a * (1 - sy) + b * sy - 0.5) * weight;
      }
    }
  }
  return out;
}

function map(fill) {
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) fill(i, data, i * 4);
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * relief:  slope x, slope z, ambient occlusion, height (with stones)
 * earth:   the same without stones, for the larger shapes
 * surface: roughness, stones, caustics, large soft noise
 */
export function groundMaps() {
  const random = rng(7);
  const lumps = noiseField(random, 6, 6), grit = noiseField(random, 64, 3, 0.7), soft = noiseField(random, 3, 3);
  const high = new Float32Array(S * S), stone = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const clod = 1 - Math.abs(lumps[i]) * 2.4; // creased, like broken earth
    high[i] = lumps[i] * 9 + clod * 3.4 + grit[i] * 2.2;
  }
  const earth = high.slice();
  // stones pressed into the dirt, knocked out of round
  for (let n = 0; n < 620; n++) {
    const r = 1.6 + random() ** 4 * 10, bite = random() * 6.28, cx = random() * S, cy = random() * S, flat = 0.55 + random() * 0.8, turn = random() * 3.14;
    const c = Math.cos(turn), s = Math.sin(turn), base = high[wrap(cy | 0) * S + wrap(cx | 0)];
    for (let y = -r * 1.5 | 0; y <= r * 1.5; y++) {
      for (let x = -r * 1.5 | 0; x <= r * 1.5; x++) {
        const u = (x * c + y * s) / r, v = (y * c - x * s) / (r * flat), a = Math.atan2(v, u), k = 1 + 0.16 * Math.sin(a * 3 + bite) + 0.1 * Math.sin(a * 5 - bite * 2), d = 1 - (u * u + v * v) * k * k;
        if (d <= 0) continue;
        const i = wrap((cy | 0) + y) * S + wrap((cx | 0) + x), top = base + Math.sqrt(d) * r * 0.62 - r * 0.24 + grit[i] * 0.9;
        if (top > high[i]) { high[i] = top; stone[i] = Math.min(1, stone[i] + smooth(0, 0.4, d)); }
      }
    }
  }
  /** How far each point sits below its surroundings. */
  const cavities = (field) => {
    const wide = field.slice(), pass = new Float32Array(S * S), R = 7;
    for (const [step, jump] of [[1, S], [S, 1]]) {
      pass.set(wide);
      for (let j = 0; j < S; j++) {
        let sum = 0;
        for (let k = -R; k <= R; k++) sum += pass[j * jump + wrap(k) * step];
        for (let k = 0; k < S; k++) { wide[j * jump + k * step] = sum / (2 * R + 1); sum += pass[j * jump + wrap(k + R + 1) * step] - pass[j * jump + wrap(k - R) * step]; }
      }
    }
    return wide.map((v, i) => field[i] - v);
  };
  // caustics: bright lines along the borders of drifting cells
  const cells = 11, seeds = Array.from({ length: cells * cells }, () => [random(), random()]);
  const light = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x, u = (x / S) * cells + lumps[i] * 0.5, v = (y / S) * cells + soft[i] * 0.5, cu = Math.floor(u), cv = Math.floor(v);
      let a = 9, b = 9;
      for (let q = -1; q <= 1; q++) {
        for (let p = -1; p <= 1; p++) {
          const s = seeds[((cv + q + cells) % cells) * cells + ((cu + p + cells) % cells)];
          const d = Math.hypot(cu + p + s[0] - u, cv + q + s[1] - v);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
      }
      light[i] = Math.pow(1 - clamp((b - a) * 1.5, 0, 1), 5);
    }
  }
  const hollow = cavities(high);
  const slopes = (field, gap) => {
    const at = (x, y) => field[wrap(y) * S + wrap(x)];
    return map((i, d, o) => {
      const x = i % S, y = (i / S) | 0;
      d[o] = clamp(128 + (at(x - 1, y) - at(x + 1, y)) * 42, 0, 255);
      d[o + 1] = clamp(128 + (at(x, y - 1) - at(x, y + 1)) * 42, 0, 255);
      d[o + 2] = clamp(225 + gap[i] * 34, 60, 255);
      d[o + 3] = clamp(118 + field[i] * 11, 0, 255);
    });
  };
  const surface = map((i, d, o) => {
    d[o] = clamp(222 - stone[i] * 70 + grit[i] * 60 + hollow[i] * 9, 0, 255);
    d[o + 1] = stone[i] * 255;
    d[o + 2] = light[i] * 255;
    d[o + 3] = clamp(128 + soft[i] * 210, 0, 255);
  });
  return { relief: slopes(high, hollow), earth: slopes(earth, cavities(earth)), surface };
}
