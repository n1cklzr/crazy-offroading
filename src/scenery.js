// Sky, lights, terrain mesh with live ruts, puddle water, trees and trackside props.
import * as THREE from 'three';
import {
  Fn, texture, attribute, positionLocal, positionWorld, cameraPosition, normalWorld, normalWorldGeometry, cameraViewMatrix,
  vec2, vec3, vec4, float, mix, smoothstep, max, min, pow, dot, exp, normalize, reflect, reflector, uniform, time, fog,
  color as colorUniform, mx_fractal_noise_float,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { N, CELL, HALF, SIZE, TRACK_WIDTH } from './world.js';
import { fbm, noise, rng, smooth } from './noise.js';
import { groundMaps } from './textures.js';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.42, 0.35).normalize();
const HORIZON = new THREE.Color(0xc4a183);
const sunDir = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
const maps = groundMaps();

/** Light coming through leaves and grass when the sun is behind them (a cheap stand-in for subsurface scattering). */
const glowThrough = (tint, strength) => {
  const view = normalize(positionWorld.sub(cameraPosition));
  const through = pow(max(dot(view, normalize(sunDir.add(normalWorld.mul(0.35)))), 0), 3.5);
  return vec3(tint.r, tint.g, tint.b).mul(through.mul(strength));
};

export function buildSky(scene) {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const horizon = colorUniform(HORIZON);
  material.colorNode = Fn(() => {
    const d = normalize(positionLocal);
    const y = max(d.y, 0);
    let col = mix(horizon, colorUniform(new THREE.Color(0.13, 0.2, 0.33)), pow(y, 0.55));
    const sun = max(dot(d, sunDir), 0);
    const puff = mx_fractal_noise_float(vec3(d.x.div(y.add(0.12)), 0.5, d.z.div(y.add(0.12))).mul(1.6), 5, 2.1, 0.55);
    const c = smoothstep(-0.08, 0.5, puff);
    const cloud = mix(vec3(0.1, 0.11, 0.14), vec3(1.0, 0.62, 0.36), pow(sun, 3).mul(0.85).add(0.08));
    col = mix(col, cloud, c.mul(smoothstep(0, 0.12, y)).mul(0.92));
    col = col.add(vec3(1.0, 0.55, 0.2).mul(pow(sun, 12).mul(0.55)));
    col = col.add(vec3(1.0, 0.8, 0.55).mul(pow(sun, 900).mul(14).mul(float(1).sub(c))));
    return mix(horizon, col, smoothstep(-0.02, 0.09, d.y));
  })();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), material);
  sky.frustumCulled = false;
  scene.add(sky);
  // Fog with body: thick near the ground, drifting, and glowing towards the sun.
  const density = uniform(0.0058);
  scene.fogNode = Fn(() => {
    const ray = positionWorld.sub(cameraPosition), far = ray.length(), way = ray.div(far.max(0.001));
    const haze = float(1).sub(exp(density.mul(far).pow(2).negate()));
    // exponential height fog, integrated along the view ray
    const fall = float(0.22), rise = way.y.mul(fall), climb = rise.abs().max(0.0005).mul(rise.lessThan(0).select(-1, 1));
    const drift = texture(maps.surface, positionWorld.xz.mul(0.011).add(vec2(time.mul(0.006), time.mul(0.0035)))).a;
    const mist = exp(cameraPosition.y.add(1.5).mul(fall).negate().min(1.2)).mul(float(1).sub(exp(climb.mul(far).negate().clamp(-20, 12)))).div(climb).max(0)
      .mul(density).mul(drift.mul(1.7)).mul(smoothstep(4, 40, far));
    const amount = float(1).sub(float(1).sub(haze).mul(exp(mist.negate()))).clamp(0, 1);
    const glow = pow(max(dot(way, sunDir), 0), 5);
    const shade = mix(vec3(HORIZON.r, HORIZON.g, HORIZON.b).mul(0.8), vec3(1.15, 0.72, 0.4), glow.mul(0.75));
    return fog(shade, amount);
  })();

  const hemi = new THREE.HemisphereLight(0x8fa9d6, 0x3a2a1c, 1.15);
  const sun = new THREE.DirectionalLight(0xffc28a, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.6; // soft edges
  scene.add(hemi, sun, sun.target);
  /** Keeps the shadow map around `focus`, moved in whole texels so that edges do not shimmer. */
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize(), over = new THREE.Vector3().crossVectors(SUN_DIR, side);
  const follow = (focus) => {
    const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x, at = sun.target.position;
    at.set(0, 0, 0);
    for (const [axis, size] of [[side, texel], [over, texel], [SUN_DIR, 1]]) at.addScaledVector(axis, Math.round(focus.dot(axis) / size) * size);
    sun.position.copy(at).addScaledVector(SUN_DIR, 90);
  };
  return { sky, sun, hemi, follow, setHaze: (v) => { density.value = v; } };
}

export function buildTerrain(scene, world) {
  const CHUNK = 55;
  const chunks = [];

  // tyre ruts are painted into a mask: darker, wetter ground where wheels have been
  let RUT = 2048;
  const rutCanvas = document.createElement('canvas');
  rutCanvas.width = rutCanvas.height = RUT;
  const rutCtx = rutCanvas.getContext('2d');
  rutCtx.fillStyle = '#000';
  rutCtx.fillRect(0, 0, RUT, RUT);
  const rutTex = new THREE.CanvasTexture(rutCanvas);
  rutTex.flipY = false;
  rutTex.anisotropy = 8;

  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0 });
  const ground = positionWorld.xz;
  // the same maps at three sizes, turned against each other so the repeat never shows
  const turned = vec2(ground.x.mul(0.8).sub(ground.y.mul(0.6)), ground.x.mul(0.6).add(ground.y.mul(0.8)));
  const near = texture(maps.relief, ground.mul(0.42)), mid = texture(maps.earth, turned.mul(0.105)), skin = texture(maps.surface, ground.mul(0.42));
  const wide = texture(maps.surface, turned.mul(0.017)).a;
  const rutUv = ground.div(SIZE).add(0.5), reach = 0.16 / SIZE;
  const rut = texture(rutTex, rutUv).r;
  const rutSlope = vec2(
    texture(rutTex, rutUv.sub(vec2(reach, 0))).r.sub(texture(rutTex, rutUv.add(vec2(reach, 0))).r),
    texture(rutTex, rutUv.sub(vec2(0, reach))).r.sub(texture(rutTex, rutUv.add(vec2(0, reach))).r));
  // how deep this point lies under standing water (negative above it)
  const deep = attribute('pool', 'float').sub(positionWorld.y), under = smoothstep(0, 0.05, deep), shore = smoothstep(-0.2, 0.01, deep);
  const wetness = attribute('wet', 'float').mul(0.8).add(rut.mul(0.55)).add(smoothstep(0.55, 0.72, wide).mul(0.3)).add(shore.mul(0.5)).clamp(0, 1);
  const cavity = near.b.mul(mid.b.mul(0.5).add(0.5));
  // two drifting layers of the same pattern; only their overlap is bright, which is how caustics dance
  const dance = min(
    texture(maps.surface, ground.mul(0.36).add(vec2(time.mul(0.021), time.mul(0.013)))).b,
    texture(maps.surface, turned.mul(0.29).sub(vec2(time.mul(0.017), time.mul(0.022)))).b);
  const caustics = dance.mul(under).mul(exp(deep.max(0).mul(-3.2))).mul(5);
  const stone = skin.g.mul(float(1).sub(wetness.mul(0.6)));
  // multiplies the vertex colour
  const tone = vec3(near.a.mul(0.95).add(0.5).mul(mid.a.mul(0.7).add(0.62)).mul(wide.mul(0.5).add(0.75)));
  material.colorNode = mix(tone, vec3(1.1, 1.24, 1.42).mul(near.a.add(0.3)), stone.mul(0.42))
    .mul(float(1).sub(wetness.mul(0.5))).mul(cavity.mul(0.55).add(0.45)).mul(caustics.add(1));
  material.aoNode = cavity;
  // water fills the low spots first, so those turn glossy while the lumps stay matt
  const puddled = smoothstep(0.42, 1.05, wetness.add(float(0.45).sub(near.a).mul(0.9)));
  material.roughnessNode = mix(skin.r.mul(0.35).add(0.62), float(0.3), puddled);
  material.normalNode = Fn(() => {
    const slope = near.rg.sub(0.502).mul(1.7).add(mid.rg.sub(0.502).mul(1.5)).mul(float(1).sub(puddled.mul(0.62))).add(rutSlope.mul(0.55));
    return cameraViewMatrix.mul(vec4(normalize(normalWorldGeometry.add(vec3(slope.x, 0, slope.y))), 0)).xyz.normalize();
  })();

  const dirt = new THREE.Color(0x6b4c33), mudC = new THREE.Color(0x35200f), grass = new THREE.Color(0x4a5424);
  const dry = new THREE.Color(0x8a7040), rock = new THREE.Color(0x5b534a), c = new THREE.Color();

  for (let cz = 0; cz < (N - 1) / CHUNK; cz++) {
    for (let cx = 0; cx < (N - 1) / CHUNK; cx++) {
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      const geo = new THREE.PlaneGeometry(CHUNK * CELL, CHUNK * CELL, CHUNK, CHUNK);
      geo.rotateX(-Math.PI / 2);
      geo.translate((x0 + CHUNK / 2) * CELL - HALF, 0, (z0 + CHUNK / 2) * CELL - HALF);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3), wet = new Float32Array(pos.count), pool = new Float32Array(pos.count);
      const indices = new Int32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const gx = Math.round((pos.getX(i) + HALF) / CELL), gz = Math.round((pos.getZ(i) + HALF) / CELL);
        const k = gz * N + gx;
        indices[i] = k;
        pos.setY(i, world.height[k]);
        const wx = pos.getX(i), wz = pos.getZ(i);
        const slope = Math.abs(world.height[k] - world.height[Math.min(k + 1, N * N - 1)]);
        c.copy(grass).lerp(dry, smooth(0.4, 0.65, fbm(wx * 0.03, wz * 0.03)));
        c.lerp(rock, smooth(0.5, 1.2, slope));
        c.lerp(dirt, world.onTrack[k]).lerp(mudC, world.mud[k] * 0.9);
        c.multiplyScalar(0.85 + noise(wx * 0.7, wz * 0.7) * 0.3);
        c.toArray(colors, i * 3);
        wet[i] = world.mud[k];
        pool[i] = world.pool[k];
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('wet', new THREE.BufferAttribute(wet, 1));
      geo.setAttribute('pool', new THREE.BufferAttribute(pool, 1));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      scene.add(mesh);
      chunks.push({ geo, indices, x0, z0 });
    }
  }

  let rutDirty = false, timer = 0, meshTimer = 0;
  const px = (v) => ((v + HALF) / SIZE) * RUT;
  function wornLines() {
    const r = rng(19);
    for (let line = 0; line < 14; line++) {
      const lateral = (r() - 0.5) * TRACK_WIDTH * 0.75, phase = r() * 7, alpha = 0.1 + r() * 0.22;
      rutCtx.strokeStyle = `rgba(255,255,255,${alpha})`;
      rutCtx.lineWidth = ((0.25 + r() * 0.35) / SIZE) * RUT;
      rutCtx.beginPath();
      for (let s = 0; s <= world.length; s += 2) {
        const { pos } = world.pointAt(s, lateral + Math.sin(s * 0.045 + phase) * 1.3);
        if (s) rutCtx.lineTo(px(pos.x), px(pos.z));
        else rutCtx.moveTo(px(pos.x), px(pos.z));
      }
      rutCtx.stroke();
    }
  }
  wornLines();

  return {
    paintRut(a, b, width, strength) {
      rutCtx.strokeStyle = `rgba(255,255,255,${strength})`;
      rutCtx.lineWidth = (width / SIZE) * RUT;
      rutCtx.lineCap = 'round';
      rutCtx.beginPath();
      rutCtx.moveTo(px(a.x), px(a.z));
      rutCtx.lineTo(px(b.x), px(b.z));
      rutCtx.stroke();
      rutDirty = true;
    },
    setRutResolution(size) {
      if (size === RUT) return;
      RUT = size;
      rutCanvas.width = rutCanvas.height = size;
      rutTex.dispose();
      this.reset();
    },
    update(dt) {
      timer += dt;
      meshTimer += dt;
      // re-uploading the mask is the expensive part, so do it sparingly
      if (rutDirty && timer > 0.25) { rutTex.needsUpdate = true; rutDirty = false; timer = 0; }
      if (meshTimer < 0.2 || !world.dirty.size) return;
      meshTimer = 0;
      const hit = new Set();
      for (const k of world.dirty) {
        const x = k % N, z = (k / N) | 0;
        for (const ch of chunks) if (x >= ch.x0 && x <= ch.x0 + CHUNK && z >= ch.z0 && z <= ch.z0 + CHUNK) hit.add(ch);
      }
      world.dirty.clear();
      for (const ch of hit) {
        const pos = ch.geo.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setY(i, world.height[ch.indices[i]]);
        pos.needsUpdate = true;
        ch.geo.computeVertexNormals();
      }
    },
    reset() {
      world.height.set(world.original);
      for (let k = 0; k < N * N; k++) world.dirty.add(k);
      rutCtx.fillStyle = '#000';
      rutCtx.fillRect(0, 0, RUT, RUT);
      wornLines();
      rutDirty = true;
    },
  };
}

function banner(text, width) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, 1024, 160);
  g.fillStyle = '#ff6a13'; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 146, 1024, 14);
  g.fillStyle = '#f4efe6';
  g.font = 'italic 900 100px Impact, "Arial Narrow", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 512, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.156), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide }));
}

const leaves = (material, tint, strength) => { material.emissiveNode = glowThrough(tint, strength); return material; };

export function buildProps(scene, world) {
  const r = rng(42), o = new THREE.Object3D(), col = new THREE.Color();
  const CELLS = 4;
  const cells = []; // { mesh, full, kind, x, z }

  /** Scatters instances, then buckets them into grid cells with one InstancedMesh each. */
  const scatter = (kind, geo, material, count, minOffset, maxOffset, place, shadows) => {
    const buckets = Array.from({ length: CELLS * CELLS }, () => []);
    let n = 0;
    for (let tries = 0; n < count && tries < count * 12; tries++) {
      const x = (r() - 0.5) * (SIZE - 8), z = (r() - 0.5) * (SIZE - 8);
      const d = world.project(x, z).offset;
      if (d < minOffset || d > maxOffset) continue;
      place(x, world.heightAt(x, z), z);
      o.updateMatrix();
      const cell = Math.floor((z / SIZE + 0.5) * CELLS) * CELLS + Math.floor((x / SIZE + 0.5) * CELLS);
      buckets[cell].push([o.matrix.clone(), col.clone()]);
      n++;
    }
    buckets.forEach((list, i) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(([m, c], k) => { mesh.setMatrixAt(k, m); mesh.setColorAt(k, c); });
      mesh.computeBoundingSphere();
      mesh.receiveShadow = false;
      mesh.castShadow = shadows;
      scene.add(mesh);
      cells.push({
        mesh, full: list.length, kind,
        x: ((i % CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2, z: (Math.floor(i / CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2,
      });
    });
  };

  // pines: five ragged tiers merged into one geometry
  const pine = mergeGeometries([[2.3, 2.6, 2.8], [2.0, 2.4, 3.9], [1.65, 2.3, 5.0], [1.3, 2.1, 6.1], [0.95, 2.0, 7.2]].map(([rad, h, y], tier) => {
    const g = new THREE.ConeGeometry(rad, h, 16, 3, true);
    const p = g.attributes.position, jag = rng(100 + tier);
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > h * 0.45) continue;
      const k = 0.62 + jag() * 0.7;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) + (jag() - 0.6) * 0.45, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    g.translate(0, y, 0);
    return g;
  }));
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 3.4, 6);
  trunkGeo.translate(0, 1.5, 0);
  const trunks = [];
  scatter('tree', pine, leaves(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide, flatShading: true }), new THREE.Color(0.5, 0.42, 0.07), 0.55), 1100, TRACK_WIDTH + 2, 999, (x, y, z) => {
    o.position.set(x, y - 0.2, z);
    o.rotation.set((r() - 0.5) * 0.08, r() * 6, (r() - 0.5) * 0.08);
    o.scale.setScalar(0.7 + r() * 0.9);
    o.updateMatrix();
    trunks.push(o.matrix.clone());
    col.setHSL(0.24 + r() * 0.08, 0.34, 0.07 + r() * 0.06);
  }, true);
  // trunks reuse the tree transforms, cell by cell
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x33241a, roughness: 1 });
  for (const c of cells.filter((c) => c.kind === 'tree')) {
    const mesh = new THREE.InstancedMesh(trunkGeo, trunkMat, c.full);
    const m = new THREE.Matrix4();
    for (let k = 0; k < c.full; k++) { c.mesh.getMatrixAt(k, m); mesh.setMatrixAt(k, m); }
    mesh.computeBoundingSphere();
    scene.add(mesh);
    cells.push({ mesh, full: c.full, kind: 'trunk', x: c.x, z: c.z });
  }

  // boulders: knocked-about spheres, with cracks and lichen from the ground maps
  const rockGeo = new THREE.IcosahedronGeometry(1, 3), rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const [x, y, z] = [rp.getX(i), rp.getY(i), rp.getZ(i)], k = 0.55 + fbm(x * 1.3 + 9, y * 1.3 + z * 1.7 + 4, 3) * 0.95;
    rp.setXYZ(i, Math.round(x * k * 4.5) / 9 + x * k * 0.5, y * k, Math.round(z * k * 4.5) / 9 + z * k * 0.5);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 });
  const face = texture(maps.earth, vec2(positionWorld.x.add(positionWorld.z), positionWorld.y.mul(1.3).add(positionWorld.z.mul(0.4))).mul(0.5));
  rockMat.colorNode = mix(vec3(face.a.mul(1.5).add(0.2)), vec3(0.75, 0.85, 0.4), smoothstep(0.35, 0.9, normalWorldGeometry.y).mul(smoothstep(0.42, 0.6, face.a)).mul(0.6)).mul(face.b);
  rockMat.normalNode = cameraViewMatrix.mul(vec4(normalize(normalWorldGeometry.add(vec3(face.r.sub(0.502), face.g.sub(0.502), face.r.sub(face.g)).mul(1.8))), 0)).xyz.normalize();
  scatter('rock', rockGeo, rockMat, 420, TRACK_WIDTH, 80, (x, y, z) => {
    const s = 0.25 + r() * r() * 1.8;
    o.position.set(x, y - s * 0.12, z); // sunk in a little
    o.rotation.set((r() - 0.5) * 0.7, r() * 6, (r() - 0.5) * 0.7);
    o.scale.set(s, s * 0.8, s * 1.2);
    col.setHSL(0.08, 0.1, 0.12 + r() * 0.1);
  }, true);

  const pebbleGeo = new THREE.DodecahedronGeometry(1, 0);
  const pebbles = new THREE.InstancedMesh(pebbleGeo, new THREE.MeshStandardMaterial({ roughness: 0.75 }), 3500);
  for (let i = 0; i < 3500; i++) {
    const { pos } = world.pointAt(r() * world.length, (r() - 0.5) * TRACK_WIDTH * 1.2);
    const s = 0.04 + r() * r() * 0.16;
    o.position.set(pos.x, pos.y + s * 0.2, pos.z);
    o.rotation.set(r() * 3, r() * 6, r() * 3);
    o.scale.set(s, s * 0.6, s);
    o.updateMatrix();
    pebbles.setMatrixAt(i, o.matrix);
    pebbles.setColorAt(i, col.setHSL(0.065, 0.4, 0.05 + r() * 0.13));
  }
  pebbles.receiveShadow = true;
  scene.add(pebbles);

  // grass tufts
  const points = [], ups = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28, out = r() * 0.13, x = Math.cos(a) * out, z = Math.sin(a) * out, turn = r() * 6.28, w = 0.016 + r() * 0.012;
    const wx = Math.cos(turn) * w, wz = Math.sin(turn) * w, tall = 0.3 + r() * 0.35, bx = Math.cos(a) * tall * 0.35, bz = Math.sin(a) * tall * 0.35;
    const mid = [x + bx * 0.35, tall * 0.6, z + bz * 0.35], tip = [x + bx, tall, z + bz];
    points.push(x - wx, 0, z - wz, x + wx, 0, z + wz, mid[0] + wx, mid[1], mid[2] + wz, x - wx, 0, z - wz, mid[0] + wx, mid[1], mid[2] + wz, mid[0] - wx, mid[1], mid[2] - wz, mid[0] - wx, mid[1], mid[2] - wz, mid[0] + wx, mid[1], mid[2] + wz, ...tip);
    for (let k = 0; k < 9; k++) ups.push(Math.cos(a) * 0.3, 0.95, Math.sin(a) * 0.3);
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(ups, 3));
  scatter('grass', blade, leaves(new THREE.MeshStandardNodeMaterial({ roughness: 1, side: THREE.DoubleSide }), new THREE.Color(0.42, 0.36, 0.07), 0.5), 15000, TRACK_WIDTH * 0.72, 40, (x, y, z) => {
    o.position.set(x, y - 0.05, z);
    o.rotation.set((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3);
    const g = 1.1 + r() * 1.3;
    o.scale.set(g * 1.3, g * (0.7 + r() * 0.5), g * 1.3);
    col.setHSL(0.15 + r() * 0.09, 0.42, 0.07 + r() * 0.08);
  }, false);

  // course markers along both edges
  const tyreGeo = new THREE.TorusGeometry(0.36, 0.17, 10, 20);
  const tyres = new THREE.InstancedMesh(tyreGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), 220);
  let t = 0;
  for (let s = 0; s < world.length && t < 219; s += 12) {
    for (const side of [-1, 1]) {
      const { pos, tan } = world.pointAt(s, side * TRACK_WIDTH * 0.68);
      o.position.set(pos.x, pos.y + 0.12, pos.z); // half buried, standing along the edge
      o.rotation.set((r() - 0.5) * 0.3, Math.atan2(tan.x, tan.z) + Math.PI / 2 + (r() - 0.5) * 0.5, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      tyres.setMatrixAt(t, o.matrix);
      tyres.setColorAt(t, col.set((t >> 1) % 2 ? 0xb9b2a4 : 0xa83a0c));
      t++;
    }
  }
  tyres.count = t;
  tyres.castShadow = true;
  scene.add(tyres);

  // gates: start/finish plus one over each big jump
  const post = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, metalness: 0.6, roughness: 0.4 });
  const gate = (s, label) => {
    const g = new THREE.Group();
    const { pos, tan } = world.pointAt(s);
    const w = TRACK_WIDTH * 1.35;
    for (const side of [-1, 1]) {
      const p = world.pointAt(s, side * w / 2).pos;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 9, 8), post);
      leg.position.set(side * w / 2, p.y - pos.y + 3.5, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    const b = banner(label, w);
    b.position.y = 7;
    b.rotation.y = Math.PI;
    b.castShadow = false; // a low sun turns the banner into a black slab across the road
    g.add(b);
    g.position.copy(pos);
    g.rotation.y = Math.atan2(tan.x, tan.z);
    scene.add(g);
  };
  gate(0, 'OFF-ROAD BEASTS');
  gate(world.length * 0.475, 'SEND IT');
  gate(world.length * 0.845, 'THE SWAMP');

  let distance = 480;
  return {
    setQuality(q) {
      distance = q.distance;
      for (const c of cells) c.mesh.count = Math.max(1, Math.round(c.full * q.scenery));
      pebbles.count = Math.round(3500 * q.scenery);
    },
    /** Hides cells that are lost in the fog anyway. */
    cull(camera) {
      for (const c of cells) {
        const d = Math.hypot(c.x - camera.x, c.z - camera.z);
        c.mesh.visible = d < (c.kind === 'grass' ? distance * 0.35 : distance) + SIZE / CELLS * 0.75;
      }
    },
  };
}

/** Standing water in the mud pits: rippling, see-through at the edges, mirroring the real scene when `planar` is on. */
export function buildWater(scene, world) {
  const mirror = new THREE.Object3D(); // the plane being mirrored; follows whichever pool is nearest
  mirror.rotateX(-Math.PI / 2);
  scene.add(mirror);
  const make = (planar) => {
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const flat = positionWorld.xz, depth = attribute('depth', 'float');
    const wave = (scale, dx, dz) => texture(maps.earth, flat.mul(scale).add(vec2(time.mul(dx), time.mul(dz)))).rg.sub(0.502);
    const ripple = wave(0.11, 0.012, 0.008).add(wave(0.23, -0.015, 0.011)).mul(0.16);
    const view = normalize(positionWorld.sub(cameraPosition)), n = normalize(vec3(ripple.x, 1, ripple.y));
    const facing = max(dot(view.negate(), n), 0), fresnel = pow(float(1).sub(facing), 4).mul(0.9).add(0.08);
    const bounce = reflect(view, n);
    let seen = mix(vec3(HORIZON.r, HORIZON.g, HORIZON.b).mul(0.8), vec3(0.16, 0.2, 0.28), pow(max(bounce.y, 0), 0.5));
    if (planar) {
      const image = reflector({ target: mirror, resolutionScale: 0.5, bounces: false });
      image.uvNode = image.uvNode.add(ripple.mul(0.55));
      seen = image.rgb;
    }
    const glint = pow(max(dot(bounce, sunDir), 0), 380).mul(9).add(pow(max(dot(bounce, sunDir), 0), 24).mul(0.25));
    const murk = mix(vec3(0.105, 0.066, 0.034), vec3(0.05, 0.03, 0.015), smoothstep(0.02, 0.25, depth));
    material.colorNode = mix(murk, seen, fresnel).add(vec3(1, 0.72, 0.42).mul(glint));
    material.opacityNode = smoothstep(0, 0.035, depth).mul(max(mix(float(0.42), float(0.9), smoothstep(0, 0.22, depth)), fresnel));
    return material;
  };
  const plain = make(false);
  let planar = null, wanted = false;
  const sheets = world.pools.map((p) => {
    const xs = 40, zs = Math.ceil(p.len * 2.4), geo = new THREE.PlaneGeometry(1, 1, xs, zs), pos = geo.attributes.position, depth = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const at = world.pointAt(p.s + pos.getY(i) * p.len * 1.2, pos.getX(i) * TRACK_WIDTH * 1.3).pos;
      depth[i] = p.level - at.y;
      pos.setXYZ(i, at.x, p.level, at.z);
    }
    geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
    geo.deleteAttribute('normal');
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, plain);
    mesh.renderOrder = 1;
    scene.add(mesh);
    return { mesh, p };
  });
  return {
    setReflections(on) { wanted = on; if (on) planar ??= make(true); for (const s of sheets) s.mesh.material = plain; },
    update(camera) {
      if (!wanted) return;
      let best = null, gap = 70;
      for (const s of sheets) {
        const d = s.mesh.geometry.boundingSphere.center.distanceTo(camera) - s.p.len * 0.6;
        if (d < gap) { gap = d; best = s; }
      }
      for (const s of sheets) s.mesh.material = s === best ? planar : plain;
      if (best) { mirror.position.y = best.p.level; mirror.position.x = camera.x; mirror.position.z = camera.z; mirror.updateMatrixWorld(); }
    },
  };
}
