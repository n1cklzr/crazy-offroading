// The three Sur-Rons, exported from assets/blender by export_game.py and packed into the page.
import * as THREE from 'three';
import { Fn, attribute, dot, float, int, mat3, max, mix, mx_noise_float, normalGeometry, normalLocal, normalWorld, positionGeometry, positionViewDirection, normalView, pow, smoothstep, uniform, uniformArray, vec3, vec4 } from 'three/tsl';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { SUN_DIR } from './scenery.js';
import light from '../assets/bikes/light_bee_x.bin?inline';
import lightLow from '../assets/bikes/light_bee_x_low.bin?inline';
import hyper from '../assets/bikes/hyper_bee.bin?inline';
import hyperLow from '../assets/bikes/hyper_bee_low.bin?inline';
import ultra from '../assets/bikes/ultra_bee.bin?inline';
import ultraLow from '../assets/bikes/ultra_bee_low.bin?inline';

const FILES = { light: [light, lightLow], hyper: [hyper, hyperLow], ultra: [ultra, ultraLow] };
/** key → [detailed, light] models; each has a `head` (measurements) and `parts` (geometry by name). */
export const BIKES = {};

async function unpack(url) {
  const text = atob(url.slice(url.indexOf(',') + 1));
  const packed = Uint8Array.from(text, (c) => c.charCodeAt(0));
  const buffer = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const parts = {};
  for (const [name, p] of Object.entries(head.parts)) {
    const n = p.verts, at = 4 + size + p.at;
    const xyz = new Int16Array(buffer, at, n * 3), nor = new Int8Array(buffer, at + n * 6, n * 3), mat = new Uint8Array(buffer, at + n * 9, n);
    const from = at + Math.ceil((n * 10) / 4) * 4;
    const index = p.wide ? new Uint32Array(buffer, from, p.tris * 3) : new Uint16Array(buffer, from, p.tris * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(xyz, (v) => v * head.scale), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(nor, (v) => v / 127), 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    paintGeometry(g, (i) => head.materials[mat[i]]);
    parts[name] = g;
  }
  return { head, parts };
}

export async function loadBikes() {
  await MeshoptSimplifier.ready.catch(() => {}); // without it every copy is simply as detailed as the first
  await Promise.all(Object.entries(FILES).map(async ([key, pair]) => { BIKES[key] = await Promise.all(pair.map(unpack)); }));
}

/** Writes per-vertex colour and surface. `at(i)` gives [name, r, g, b, roughness, metalness, glow]. */
export function paintGeometry(g, at) {
  const n = g.attributes.position.count, tint = new Uint8Array(n * 4), surface = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [, r, gr, b, rough, metal, glow] = at(i);
    // square roots keep detail in the dark colours
    tint.set([Math.sqrt(r) * 255, Math.sqrt(gr) * 255, Math.sqrt(b) * 255, 255], i * 4);
    surface.set([rough * 255, metal * 255, Math.min(1, glow / 10) * 255, 255], i * 4);
  }
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute('surface', new THREE.BufferAttribute(surface, 4, true));
}

/** Joins `list` ({ geometry, part }) into one shape per entry of `shares`, each with that share of the triangles. */
export function assemble(list, shares) {
  const total = list.reduce((n, l) => n + l.geometry.attributes.position.count, 0);
  const joined = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), tint: new Uint8Array(total * 4), surface: new Uint8Array(total * 4) };
  const lists = shares.map(() => []);
  let at = 0;
  for (const { geometry, part } of list) {
    const a = geometry.attributes, n = a.position.count, index = Uint32Array.from(geometry.index.array);
    for (const [name, size] of [['position', 3], ['normal', 3], ['tint', 4], ['surface', 4]]) joined[name].set(a[name].array, at * size);
    for (let i = 0; i < n; i++) joined.surface[(at + i) * 4 + 3] = part; // which entry of the table moves it
    shares.forEach((share, k) => {
      let list = index;
      const want = Math.max(24, Math.floor((index.length * share) / 3)) * 3;
      if (share < 1 && MeshoptSimplifier.supported && index.length > want) [list] = MeshoptSimplifier.simplify(index, a.position.array, 3, want, 0.2);
      for (const i of list) lists[k].push(i + at);
    });
    at += n;
  }
  const attributes = {
    position: new THREE.BufferAttribute(joined.position, 3), normal: new THREE.BufferAttribute(joined.normal, 3),
    tint: new THREE.BufferAttribute(joined.tint, 4, true), surface: new THREE.BufferAttribute(joined.surface, 4, true),
  };
  return lists.map((index) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
    g.setIndex(new THREE.BufferAttribute(total > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1));
    return g;
  });
}

/**
 * The look of a bike and its rider. `dirt` (0 to 1) grows mud over them in patches. With `matrices` the parts of an
 * assembled shape are each moved by their own entry, so a whole bike is a single draw.
 */
export function createSkin(matrices, dirt = uniform(0)) {
  const material = new THREE.MeshStandardNodeMaterial();
  if (matrices) {
    const table = uniformArray(matrices, 'mat4');
    material.positionNode = Fn(() => {
      const move = table.element(int(attribute('surface', 'vec4').w.mul(255).add(0.5))).toVar();
      normalLocal.assign(mat3(move).mul(normalGeometry));
      return move.mul(vec4(positionGeometry, 1)).xyz;
    })();
  }
  const tint = attribute('tint', 'vec4').rgb, surface = attribute('surface', 'vec4');
  const patches = mx_noise_float(positionGeometry.mul(11)).mul(0.6).add(mx_noise_float(positionGeometry.mul(47)).mul(0.4)).mul(0.5).add(0.5);
  const mud = smoothstep(dirt.oneMinus(), dirt.oneMinus().add(0.12), patches).mul(dirt.greaterThan(0.01).select(0.94, 0));
  const color = tint.mul(tint);
  material.colorNode = mix(color, vec3(0.05, 0.027, 0.012), mud);
  material.roughnessNode = mix(surface.x.max(0.12), patches.mul(-0.9).add(1.15).clamp(0.38, 0.95), mud); // thick mud is wetter
  material.metalnessNode = surface.y.mul(mud.oneMinus());
  // Fresnel rim: warm from the sun's side, cool from the sky, so the bike stands out from the dirt behind it
  const rim = pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 3.2);
  const sunSide = smoothstep(-0.35, 0.8, dot(normalWorld, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)));
  const edge = mix(vec3(0.1, 0.13, 0.19).mul(normalWorld.y.mul(0.5).add(0.5)), vec3(0.95, 0.55, 0.28), sunSide).mul(rim).mul(0.55);
  material.emissiveNode = color.mul(surface.z.mul(10)).mul(mud.oneMinus()).add(edge);
  return { material, dirt };
}
