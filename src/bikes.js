// The three Sur-Rons, exported from assets/blender by export_game.py and packed into the page.
import * as THREE from 'three';
import { attribute, dot, float, max, mix, mx_noise_float, normalWorld, positionLocal, positionViewDirection, normalView, pow, smoothstep, uniform, vec3 } from 'three/tsl';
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

/** One material for a whole bike or rider. `dirt` (0 to 1) grows mud over it in patches. */
export function createSkin() {
  const dirt = uniform(0);
  const material = new THREE.MeshStandardNodeMaterial();
  const tint = attribute('tint', 'vec4').rgb, surface = attribute('surface', 'vec4');
  const patches = mx_noise_float(positionLocal.mul(11)).mul(0.6).add(mx_noise_float(positionLocal.mul(47)).mul(0.4)).mul(0.5).add(0.5);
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
