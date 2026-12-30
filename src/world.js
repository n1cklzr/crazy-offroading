// Track layout and the deformable heightfield. No rendering here, so Node can test it.
import * as THREE from 'three';
import { fbm, clamp, lerp, smooth } from './noise.js';

export const SIZE = 440;          // metres
export const CELL = 1;            // heightfield resolution
export const N = SIZE / CELL + 1; // vertices per side
export const HALF = SIZE / 2;
export const TRACK_WIDTH = 11;

const CONTROL = [
  [0, -150], [70, -148], [135, -120], [150, -55], [112, -8], [140, 55],
  [120, 130], [45, 150], [2, 106], [-55, 85], [-85, 150], [-150, 130],
  [-150, 50], [-108, 4], [-145, -55], [-130, -135], [-65, -155],
];
// Features are placed by fraction of a lap.
const JUMPS = [
  { at: 0.068, h: 2.3, top: 8 }, { at: 0.303, h: 1.6, top: 6 }, { at: 0.476, h: 2.2, top: 8 },
  { at: 0.68, h: 2, top: 7 }, { at: 0.933, h: 2.6, top: 9 },
];
const WHOOPS = [{ from: 0.355, to: 0.405 }, { from: 0.79, to: 0.825 }];
const MUD = [{ at: 0.17, len: 34 }, { at: 0.44, len: 22 }, { at: 0.575, len: 40 }, { at: 0.845, len: 30 }];

export function createWorld() {
  const curve = new THREE.CatmullRomCurve3(
    CONTROL.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const length = curve.getLength();
  const count = Math.ceil(length);
  const path = curve.getSpacedPoints(count).slice(0, count); // ~1 m apart
  const step = length / count;
  const tangents = path.map((p, i) => path[(i + 1) % count].clone().sub(path[(i + count - 1) % count]).normalize());

  const baseHeight = (x, z) => {
    const edge = Math.max(Math.abs(x), Math.abs(z));
    return (fbm(x * 0.012 + 11, z * 0.012 + 3) - 0.45) * 14
      + (fbm(x * 0.06, z * 0.06, 3) - 0.45) * 1.6
      + smooth(170, HALF, edge) * 34 * (0.5 + fbm(x * 0.02, z * 0.02)); // rim hills
  };

  // Height of the graded track along the lap, then jumps and whoops on top.
  const grade = path.map((p) => (fbm(p.x * 0.012 + 11, p.z * 0.012 + 3) - 0.45) * 11);
  // graded by a machine: rises and dips stay, short bumps go
  const rough = grade.slice();
  for (let i = 0; i < count; i++) { let sum = 0, all = 0; for (let k = -28; k <= 28; k++) { const m = Math.exp(-(k * k) / 260); sum += rough[(i + k + count) % count] * m; all += m; } grade[i] = sum / all; }
  // how sharply the track turns, + to the right, smoothed over 20 m
  const bends = path.map((_, i) => {
    let sum = 0;
    for (let k = -10; k <= 10; k++) {
      const a = tangents[(i + k - 2 + count * 2) % count], b = tangents[(i + k + 2 + count * 2) % count];
      sum += (a.z * -b.x + a.x * b.z) / (4 * step);
    }
    return sum / 21;
  });
  const wrap = (d) => ((d % length) + length) % length;
  const delta = (a, b) => wrap(a - b + length / 2) - length / 2;
  // mud pits are levelled so that water can stand in them
  const pools = MUD.map((m) => ({ s: m.at * length, len: m.len, floor: grade[Math.round((m.at * length) / step) % count] }));
  for (const p of pools) {
    for (let i = 0; i < count; i++) grade[i] = lerp(p.floor, grade[i], smooth(p.len * 0.5, p.len * 0.5 + 22, Math.abs(delta(i * step, p.s))));
    p.level = p.floor - 0.53;
  }
  /** Tabletop: the face curves up and then runs dead straight to the lip, so it does not kick; a slope to land on after the top. */
  const tabletop = (d, h, top) => {
    const bend = 8, face = h / (bend / 2 + 5), run = bend + 5, down = 0.27, round = 3, foot = 9, drop = Math.max(0, h / down - round / 2 - foot / 2);
    if (d <= 0) { const x = d + run; return x <= 0 ? 0 : x < bend ? (face * x * x) / (2 * bend) : face * (x - bend / 2); }
    let x = d - top;
    if (x <= 0) return h;
    if (x < round) return h - (down * x * x) / (2 * round);
    if (x < round + drop) return h - down * (x - round / 2);
    x -= round + drop;
    return x < foot ? (down * (foot - x) ** 2) / (2 * foot) : 0;
  };
  const feature = (s) => {
    let h = 0;
    for (const j of JUMPS) h += tabletop(delta(s, j.at * length), j.h, j.top);
    for (const w of WHOOPS) {
      const a = w.from * length, b = w.to * length;
      if (s > a && s < b) h += (0.5 - 0.5 * Math.cos(((s - a) / 9.5) * Math.PI * 2)) * 0.27 * smooth(0, 8, Math.min(s - a, b - s)); // rollers
    }
    return h;
  };
  const mudAt = (s) => {
    let m = 0;
    for (const z of MUD) m = Math.max(m, 1 - smooth(z.len * 0.3, z.len * 0.55, Math.abs(delta(s, z.at * length))));
    return m;
  };

  const height = new Float32Array(N * N);
  const mud = new Float32Array(N * N);   // 0 dirt .. 1 deep mud
  const onTrack = new Float32Array(N * N);
  const pool = new Float32Array(N * N).fill(-60); // height of the standing water, far below ground where there is none

  // Nearest path sample for every vertex, stamped outwards from the path.
  const dist = new Float32Array(N * N).fill(1e9);
  const near = new Int32Array(N * N);
  const R = 24;
  for (let i = 0; i < count; i++) {
    const p = path[i];
    const cx = Math.round((p.x + HALF) / CELL), cz = Math.round((p.z + HALF) / CELL);
    for (let z = Math.max(0, cz - R); z <= Math.min(N - 1, cz + R); z++) {
      for (let x = Math.max(0, cx - R); x <= Math.min(N - 1, cx + R); x++) {
        const d = Math.hypot(x * CELL - HALF - p.x, z * CELL - HALF - p.z);
        const k = z * N + x;
        if (d < dist[k]) { dist[k] = d; near[k] = i; }
      }
    }
  }

  for (let z = 0; z < N; z++) {
    for (let x = 0; x < N; x++) {
      const k = z * N + x, wx = x * CELL - HALF, wz = z * CELL - HALF;
      let h = baseHeight(wx, wz);
      if (dist[k] < R) {
        const i = near[k], p = path[i], t = tangents[i];
        // signed offsets relative to the path sample
        const along = (wx - p.x) * t.x + (wz - p.z) * t.z;
        const s = wrap(i * step + along);
        const d = dist[k];
        const blend = 1 - smooth(TRACK_WIDTH * 0.55, R, d);
        const m = mudAt(s) * (1 - smooth(TRACK_WIDTH * 0.45, TRACK_WIDTH * 0.7, d));
        const onT = 1 - smooth(TRACK_WIDTH * 0.45, TRACK_WIDTH * 0.62, d);
        // the edges of the mud and the sides of the jumps run out gradually: nothing beside the track is a wall
        const dip = mudAt(s) * (1 - smooth(TRACK_WIDTH * 0.36, TRACK_WIDTH * 0.86, d)), side = 1 - smooth(TRACK_WIDTH * 0.45, TRACK_WIDTH * 0.95, d);
        // corners are banked, with a tall berm round the outside to lean on
        const out = Math.sign(bends[i]) * ((wx - p.x) * t.z - (wz - p.z) * t.x), sharp = Math.min(1, Math.abs(bends[i]) * 17) * (1 - mudAt(s)); // out: metres towards the outside
        const berm = Math.exp(-((d - TRACK_WIDTH * 0.78) ** 2) / (out > 0 ? 7 + sharp * 5 : 7)) * (0.8 + (out > 0 ? sharp * 0.75 : 0));
        const shape = grade[i] + feature(s) * side + berm + clamp(out, -TRACK_WIDTH * 0.55, TRACK_WIDTH * 0.55) * sharp * 0.16 - dip * 0.55;
        const lumps = (fbm(wx * 0.22, wz * 0.22, 3) - 0.45) * (0.07 + smooth(TRACK_WIDTH * 0.35, TRACK_WIDTH * 0.62, d) * 0.22 + m * 0.2);
        h = lerp(h, shape + lumps, blend);
        mud[k] = clamp(m + Math.max(0, fbm(wx * 0.05, wz * 0.05) - 0.55) * 1.6 * onT, 0, 1);
        onTrack[k] = onT;
        for (const q of pools) if (Math.abs(delta(s, q.s)) < q.len * 0.62 && d < TRACK_WIDTH * 0.72) pool[k] = q.level;
      }
      height[k] = h;
    }
  }

  // Weights of a smooth surface that passes through every grid height. The wheels roll on this: the same ground you see,
  // without the creases between its triangles.
  const soft = height.slice(), blend3 = (a, k) => (36 * a[k] + 6 * (a[k - 1] + a[k + 1] + a[k - N] + a[k + N]) + a[k - N - 1] + a[k - N + 1] + a[k + N - 1] + a[k + N + 1]) / 64;
  for (let pass = 0; pass < 3; pass++) {
    const was = soft.slice();
    for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) { const k = z * N + x; soft[k] = was[k] + height[k] - blend3(was, k); }
  }
  const original = height.slice(), originalSoft = soft.slice();
  const dirty = new Set(); // vertex indices changed by ruts since last render sync

  function sample(arr, x, z) {
    const gx = clamp((x + HALF) / CELL, 0, N - 1.001), gz = clamp((z + HALF) / CELL, 0, N - 1.001);
    const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, k = iz * N + ix;
    return lerp(lerp(arr[k], arr[k + 1], fx), lerp(arr[k + N], arr[k + N + 1], fx), fz);
  }
  const heightAt = (x, z) => sample(height, x, z);
  /** Height and facing of the ground, as the wheels feel it: fills `out` with { y, nx, ny, nz }. */
  function groundAt(x, z, out) {
    const gx = clamp((x + HALF) / CELL, 1, N - 2.001), gz = clamp((z + HALF) / CELL, 1, N - 2.001);
    const ix = Math.round(gx), iz = Math.round(gz), u = gx - ix, v = gz - iz, k = iz * N + ix;
    const a0 = 0.5 * (0.5 - u) ** 2, a1 = 0.75 - u * u, a2 = 0.5 * (0.5 + u) ** 2, da0 = u - 0.5, da1 = -2 * u, da2 = u + 0.5;
    const b0 = 0.5 * (0.5 - v) ** 2, b1 = 0.75 - v * v, b2 = 0.5 * (0.5 + v) ** 2, db0 = v - 0.5, db1 = -2 * v, db2 = v + 0.5;
    const p0 = soft[k - N - 1], p1 = soft[k - N], p2 = soft[k - N + 1], q0 = soft[k - 1], q1 = soft[k], q2 = soft[k + 1], r0 = soft[k + N - 1], r1 = soft[k + N], r2 = soft[k + N + 1];
    const p = p0 * a0 + p1 * a1 + p2 * a2, q = q0 * a0 + q1 * a1 + q2 * a2, r = r0 * a0 + r1 * a1 + r2 * a2;
    const sx = ((p0 * da0 + p1 * da1 + p2 * da2) * b0 + (q0 * da0 + q1 * da1 + q2 * da2) * b1 + (r0 * da0 + r1 * da1 + r2 * da2) * b2) / CELL;
    const sz = (p * db0 + q * db1 + r * db2) / CELL, l = 1 / Math.hypot(sx, 1, sz);
    out.y = p * b0 + q * b1 + r * b2;
    out.nx = -sx * l; out.ny = l; out.nz = -sz * l;
    return out;
  }
  const probe = {};
  const rideAt = (x, z) => groundAt(x, z, probe).y;
  const normalAt = (x, z, out = new THREE.Vector3()) => out.set(
    heightAt(x - 0.6, z) - heightAt(x + 0.6, z), 1.2,
    heightAt(x, z - 0.6) - heightAt(x, z + 0.6)).normalize();

  function dig(x, z, depth) {
    const gx = Math.round((x + HALF) / CELL), gz = Math.round((z + HALF) / CELL);
    if (gx < 1 || gz < 1 || gx > N - 2 || gz > N - 2) return;
    const k = gz * N + gx;
    const limit = original[k] - 0.05 - mud[k] * 0.16;
    if (height[k] > limit) {
      const was = height[k];
      height[k] = Math.max(limit, was - depth * (0.15 + mud[k]));
      soft[k] += height[k] - was;
      dirty.add(k);
    }
  }

  /** Fills a dug spot in again. */
  function restore(k) { height[k] = original[k]; soft[k] = originalSoft[k]; dirty.add(k); }

  function pointAt(s, lateral = 0) {
    const f = wrap(s) / step, i = Math.floor(f) % count, j = (i + 1) % count, u = f - Math.floor(f);
    const pos = path[i].clone().lerp(path[j], u);
    const tan = tangents[i].clone().lerp(tangents[j], u).normalize();
    pos.x += -tan.z * lateral;
    pos.z += tan.x * lateral;
    pos.y = heightAt(pos.x, pos.z);
    return { pos, tan };
  }

  /** Distance along the lap nearest to (x,z), searching around a previous guess. */
  function project(x, z, hint) {
    let best = 0, bd = 1e12;
    const centre = hint === undefined ? 0 : Math.round(wrap(hint) / step);
    const span = hint === undefined ? count / 2 : 40;
    for (let o = -span; o <= span; o++) {
      const i = ((centre + Math.floor(o)) % count + count) % count;
      const d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return { s: best * step, offset: Math.sqrt(bd) };
  }

  return {
    length, path, tangents, step, count, height, original, mud, onTrack, dirty,
    heightAt, normalAt, rideAt, groundAt, restore, trackAt: (x, z) => sample(onTrack, x, z), bends, mudAt: (x, z) => sample(mud, x, z), dig, pointAt, project, wrap, delta,
    curveAt(s) { const f = wrap(s) / step, i = Math.floor(f) % count; return lerp(bends[i], bends[(i + 1) % count], f - Math.floor(f)); },
    JUMPS, MUD, pools, pool, edge: dist,
  };
}
