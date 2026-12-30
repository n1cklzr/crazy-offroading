// Sky, lights, terrain mesh with live ruts, puddle water, trees and trackside props.
import * as THREE from 'three';
import {
  Fn, texture, attribute, positionLocal, positionWorld, cameraPosition, normalWorld, normalWorldGeometry, cameraViewMatrix,
  vec2, vec3, vec4, float, mix, smoothstep, max, min, pow, dot, exp, normalize, reflect, reflector, uniform, time, fog,
  color as colorUniform, mx_fractal_noise_float, uv, sin, cos, atan,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { N, CELL, HALF, SIZE, TRACK_WIDTH } from './world.js';
import { fbm, noise, rng, smooth } from './noise.js';
import { groundMaps } from './textures.js';
import { SHADOW_LAYER } from './models.js';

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

/** The clouds never move, so they are painted once into a wide picture (round the horizon, and up) and only looked up after that. */
function paintClouds(renderer) {
  const picture = new THREE.RenderTarget(2048, 512, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  const painter = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  painter.fog = false;
  painter.colorNode = Fn(() => {
    const y = uv().y.oneMinus().pow(2), round = uv().x.sub(0.5).mul(Math.PI * 2), flat = y.mul(y).oneMinus().max(0).sqrt();
    const d = vec3(sin(round).mul(flat), y, cos(round).mul(flat));
    let col = mix(colorUniform(HORIZON), colorUniform(new THREE.Color(0.13, 0.2, 0.33)), pow(y, 0.55));
    const sun = max(dot(d, sunDir), 0);
    const puff = mx_fractal_noise_float(vec3(d.x.div(y.add(0.12)), 0.5, d.z.div(y.add(0.12))).mul(1.6), 5, 2.1, 0.55);
    const c = smoothstep(-0.08, 0.5, puff);
    const cloud = mix(vec3(0.1, 0.11, 0.14), vec3(1.0, 0.62, 0.36), pow(sun, 3).mul(0.85).add(0.08));
    col = mix(col, cloud, c.mul(smoothstep(0, 0.12, y)).mul(0.92));
    return vec4(col.add(vec3(1.0, 0.55, 0.2).mul(pow(sun, 12).mul(0.55))), float(1).sub(c)); // alpha: where the sun gets through
  })();
  const quad = new THREE.QuadMesh(painter);
  renderer.setRenderTarget(picture);
  quad.render(renderer);
  renderer.setRenderTarget(null);
  painter.dispose();
  return picture.texture;
}

export function buildSky(scene, renderer) {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const horizon = colorUniform(HORIZON), clouds = paintClouds(renderer);
  material.colorNode = Fn(() => {
    const d = normalize(positionLocal), up = max(d.y, 0);
    const seen = texture(clouds, vec2(atan(d.x, d.z).div(Math.PI * 2).add(0.5), up.sqrt().oneMinus()));
    const disc = vec3(1.0, 0.8, 0.55).mul(pow(max(dot(d, sunDir), 0), 900).mul(14).mul(seen.a));
    return mix(horizon, seen.rgb.add(disc), smoothstep(-0.02, 0.09, d.y));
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
  sun.shadow.camera.layers.enable(SHADOW_LAYER);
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

export function buildTerrain(scene, world, renderer) {
  const CHUNK = 55;
  const chunks = [];

  // Tyre ruts are painted into a mask on the graphics card: darker, wetter ground where wheels have been.
  const MARKS = 400;
  const mask = new THREE.RenderTarget(2048, 2048, { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const rutTex = mask.texture;
  rutTex.anisotropy = 4;
  const above = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, -1, 1);
  const ink = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  ink.fog = false;
  // new = old + power * (1 - old); written without alpha, which a one-channel picture does not have
  Object.assign(ink, { blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor });
  ink.colorNode = vec3(attribute('power', 'float'));
  const painted = (points, power, index) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(points, 3));
    g.setAttribute('power', new THREE.BufferAttribute(power, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(g, ink), page = new THREE.Scene();
    mesh.frustumCulled = false;
    page.add(mesh);
    return { g, page, points, power };
  };
  // fresh marks wait here until the next time the mask is painted
  const quads = new Uint32Array(MARKS * 6);
  for (let q = 0; q < MARKS; q++) quads.set([0, 1, 2, 2, 1, 3].map((k) => q * 4 + k), q * 6);
  const fresh = painted(new Float32Array(MARKS * 12), new Float32Array(MARKS * 4), quads);
  let waiting = 0;
  const paint = (page, clear) => {
    const auto = renderer.autoClear, target = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(mask);
    renderer.setClearColor(0, 1);
    renderer.autoClear = clear;
    renderer.render(page, above);
    renderer.autoClear = auto;
    renderer.setClearColor(color, alpha);
    renderer.setRenderTarget(target);
  };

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

  const dirt = new THREE.Color(0x6b4a30), packed = new THREE.Color(0x4a2f1d), loose = new THREE.Color(0xa07a50), lane = new THREE.Color(), mudC = new THREE.Color(0x35200f), grass = new THREE.Color(0x3f5220);
  const dry = new THREE.Color(0x8a7040), rock = new THREE.Color(0x5b534a), c = new THREE.Color();

  const SIDE = (N - 1) / CHUNK, h = world.height;
  /** The way the ground faces at grid point `k`, taken straight from the heights around it. */
  const slopeAt = (k, out, i) => {
    const x = k % N, z = (k / N) | 0, nx = h[x ? k - 1 : k] - h[x < N - 1 ? k + 1 : k], nz = h[z ? k - N : k] - h[z < N - 1 ? k + N : k], l = Math.hypot(nx, 2 * CELL, nz);
    out.setXYZ(i, nx / l, (2 * CELL) / l, nz / l);
  };
  for (let cz = 0; cz < SIDE; cz++) {
    for (let cx = 0; cx < SIDE; cx++) {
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
        // the packed line down the middle is dark, the loose dirt pushed to the edges is pale
        const across = world.edge[k] / TRACK_WIDTH + (noise(wx * 0.35, wz * 0.35) - 0.5) * 0.16;
        lane.copy(packed).lerp(dirt, smooth(0.08, 0.3, across)).lerp(loose, smooth(0.3, 0.52, across) * (1 - smooth(0.78, 0.95, across) * 0.6));
        c.lerp(lane, 1 - smooth(0.72, 0.92, across)).lerp(mudC, world.mud[k] * 0.9);
        c.multiplyScalar(0.85 + noise(wx * 0.7, wz * 0.7) * 0.3);
        c.toArray(colors, i * 3);
        wet[i] = world.mud[k];
        pool[i] = world.pool[k];
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('wet', new THREE.BufferAttribute(wet, 1));
      geo.setAttribute('pool', new THREE.BufferAttribute(pool, 1));
      const nor = geo.attributes.normal;
      for (let i = 0; i < pos.count; i++) slopeAt(indices[i], nor, i);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      scene.add(mesh);
      chunks.push({ geo, mesh, x: (x0 + CHUNK / 2) * CELL - HALF, z: (z0 + CHUNK / 2) * CELL - HALF });
    }
  }

  // lines worn in by a season of racing, laid down once
  const worn = (() => {
    const r = rng(19), LINES = 16, count = Math.ceil(world.length / 1.5) + 1, points = new Float32Array(LINES * count * 6), power = new Float32Array(LINES * count * 2), index = [];
    for (let line = 0; line < LINES; line++) {
      const lateral = (r() + r() - 1) * TRACK_WIDTH * 0.42, phase = r() * 7, alpha = 0.12 + r() * 0.26, half = (0.12 + r() * 0.16);
      for (let i = 0; i < count; i++) {
        const { pos, tan } = world.pointAt(i * 1.5, lateral + Math.sin(i * 0.07 + phase) * 0.9), k = (line * count + i) * 2;
        points.set([pos.x + tan.z * half, -(pos.z - tan.x * half), 0, pos.x - tan.z * half, -(pos.z + tan.x * half), 0], k * 3);
        power[k] = power[k + 1] = alpha;
        if (i) index.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
    return painted(points, power, Uint32Array.from(index));
  })();
  paint(worn.page, true);

  const touched = new Set(); // everything dug up since the start of the race
  let timer = 0, meshTimer = 0;
  return {
    paintRut(a, b, width, strength) {
      if (waiting >= MARKS) return;
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, half = width / 2, ox = (-dz / l) * half, oz = (dx / l) * half, ex = (dx / l) * 0.04, ez = (dz / l) * 0.04;
      fresh.points.set([a.x + ox - ex, -(a.z + oz - ez), 0, a.x - ox - ex, -(a.z - oz - ez), 0, b.x + ox + ex, -(b.z + oz + ez), 0, b.x - ox + ex, -(b.z - oz + ez), 0], waiting * 12);
      fresh.power.fill(strength, waiting * 4, waiting * 4 + 4);
      waiting++;
    },
    update(dt) {
      timer += dt;
      meshTimer += dt;
      if (waiting && timer > 0.08) {
        timer = 0;
        for (const n of ['position', 'power']) fresh.g.attributes[n].needsUpdate = true;
        fresh.g.setDrawRange(0, waiting * 6);
        paint(fresh.page, false);
        waiting = 0;
      }
      if (meshTimer < 0.15 || !world.dirty.size) return;
      meshTimer = 0;
      // only the dug-up points move, each in every chunk that shares it
      const hit = new Set();
      const redo = (x, z) => {
        if (x < 0 || z < 0 || x >= N || z >= N) return;
        const k = z * N + x;
        for (let cz = Math.max(0, Math.ceil(z / CHUNK) - 1); cz <= Math.min(SIDE - 1, (z / CHUNK) | 0); cz++) {
          for (let cx = Math.max(0, Math.ceil(x / CHUNK) - 1); cx <= Math.min(SIDE - 1, (x / CHUNK) | 0); cx++) {
            const { geo } = chunks[cz * SIDE + cx], i = (z - cz * CHUNK) * (CHUNK + 1) + x - cx * CHUNK;
            geo.attributes.position.setY(i, h[k]);
            slopeAt(k, geo.attributes.normal, i);
            hit.add(geo);
          }
        }
      };
      for (const k of world.dirty) {
        const x = k % N, z = (k / N) | 0;
        touched.add(k);
        redo(x, z); redo(x - 1, z); redo(x + 1, z); redo(x, z - 1); redo(x, z + 1);
      }
      world.dirty.clear();
      for (const g of hit) g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    },
    reset() {
      for (const k of touched) { h[k] = world.original[k]; world.dirty.add(k); }
      touched.clear();
      waiting = 0;
      paint(worn.page, true);
    },
    /** Hides ground that is lost in the haze anyway. */
    cull(camera, distance) {
      for (const c of chunks) c.mesh.visible = Math.hypot(c.x - camera.x, c.z - camera.z) < distance * 1.25 + CHUNK * 0.7;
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
  const CELLS = 7;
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
      buckets[cellOf(x, z)].push([o.matrix.clone(), col.clone()]);
      n++;
    }
    fill(kind, geo, material, buckets, shadows);
  };
  const fill = (kind, geo, material, buckets, shadows) => buckets.forEach((list, i) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach(([m, c], k) => { mesh.setMatrixAt(k, m); mesh.setColorAt(k, c); });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = kind === 'pebble';
    mesh.castShadow = shadows;
    scene.add(mesh);
    cells.push({
      mesh, full: list.length, kind,
      x: ((i % CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2, z: (Math.floor(i / CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2,
    });
  });
  const cellOf = (x, z) => Math.floor((z / SIZE + 0.5) * CELLS) * CELLS + Math.floor((x / SIZE + 0.5) * CELLS);

  // pines: five ragged tiers merged into one geometry
  const pine = mergeGeometries([[2.3, 2.6, 2.8], [2.0, 2.4, 3.9], [1.65, 2.3, 5.0], [1.3, 2.1, 6.1], [0.95, 2.0, 7.2]].map(([rad, h, y], tier) => {
    const g = new THREE.ConeGeometry(rad, h, 12, 2, true);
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
  scatter('tree', pine, leaves(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide, flatShading: true }), new THREE.Color(0.5, 0.42, 0.07), 0.55), 1100, TRACK_WIDTH + 5, 999, (x, y, z) => {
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
  const rockGeo = new THREE.IcosahedronGeometry(1, 2), rp = rockGeo.attributes.position;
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

  const stones = Array.from({ length: CELLS * CELLS }, () => []);
  for (let i = 0; i < 3000; i++) {
    const { pos } = world.pointAt(r() * world.length, (r() < 0.5 ? -1 : 1) * (0.2 + r() * 0.75) * TRACK_WIDTH * 0.7); // swept off the middle
    const s = 0.03 + r() * r() * 0.13;
    o.position.set(pos.x, pos.y + s * 0.2, pos.z);
    o.rotation.set(r() * 3, r() * 6, r() * 3);
    o.scale.set(s, s * 0.6, s);
    o.updateMatrix();
    stones[cellOf(pos.x, pos.z)].push([o.matrix.clone(), col.clone().setHSL(0.065, 0.4, 0.05 + r() * 0.13)]);
  }
  fill('pebble', new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.75, flatShading: true }), stones, false);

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
  scatter('grass', blade, leaves(new THREE.MeshStandardNodeMaterial({ roughness: 1, side: THREE.DoubleSide }), new THREE.Color(0.42, 0.36, 0.07), 0.5), 16000, TRACK_WIDTH * 0.86, 36, (x, y, z) => {
    o.position.set(x, y - 0.05, z);
    o.rotation.set((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3);
    const g = 1.1 + r() * 1.3;
    o.scale.set(g * 1.3, g * (0.7 + r() * 0.5), g * 1.3);
    col.setHSL(0.15 + r() * 0.09, 0.42, 0.07 + r() * 0.08);
  }, false);

  // The course is marked the way a real one is: stakes and tape down both sides, boards on the outside of the corners.
  const RAIL = TRACK_WIDTH * 0.79, GAP = 3;
  const clear = (x, z, s) => { // no tape where another part of the lap comes close
    for (let i = 0; i < world.count; i += 6) if (Math.abs(world.delta(i * world.step, s)) > 45 && Math.hypot(world.path[i].x - x, world.path[i].z - z) < TRACK_WIDTH * 0.95) return false;
    return true;
  };
  const posts = Array.from({ length: CELLS * CELLS }, () => []), tape = Array.from({ length: CELLS * CELLS }, () => ({ p: [], c: [] }));
  const orange = new THREE.Color(0xf0560c), white = new THREE.Color(0xe8e2d4);
  const spots = Math.floor(world.length / GAP), spread = world.length / spots;
  for (const side of [-1, 1]) {
    let last = null;
    for (let i = 0; i <= spots; i++) {
      const s = i * spread, { pos } = world.pointAt(s, side * RAIL);
      if (!clear(pos.x, pos.z, s)) { last = null; continue; }
      const top = pos.clone(), color = i % 2 ? orange : white;
      top.y += 0.82;
      if (i < spots) {
        o.position.set(pos.x, pos.y + 0.42, pos.z);
        o.rotation.set((r() - 0.5) * 0.16, r() * 6, (r() - 0.5) * 0.16);
        o.scale.setScalar(1);
        o.updateMatrix();
        posts[cellOf(pos.x, pos.z)].push([o.matrix.clone(), new THREE.Color(i % 4 ? 0xcfc6b2 : 0xf0560c)]);
      }
      if (last) {
        // the tape sags between the stakes and changes colour half way
        const t = tape[cellOf(pos.x, pos.z)], sag = last.clone().lerp(top, 0.5);
        sag.y -= 0.09;
        for (const [a, b, c] of [[last, sag, orange], [sag, top, white]]) {
          t.p.push(a.x, a.y, a.z, b.x, b.y, b.z, a.x, a.y - 0.085, a.z, a.x, a.y - 0.085, a.z, b.x, b.y, b.z, b.x, b.y - 0.085, b.z);
          for (let k = 0; k < 6; k++) t.c.push(c.r, c.g, c.b);
        }
      }
      last = top;
    }
  }
  fill('post', new THREE.BoxGeometry(0.045, 0.95, 0.045), new THREE.MeshStandardMaterial({ roughness: 0.8 }), posts, false);
  const ribbon = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  ribbon.colorNode = vec3(0.62); // lit by the whole sky, so it reads from far away
  tape.forEach(({ p, c }, i) => {
    if (!p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const mesh = new THREE.Mesh(g, ribbon);
    scene.add(mesh);
    cells.push({ mesh, full: 0, kind: 'tape', x: ((i % CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2, z: (Math.floor(i / CELLS) + 0.5) * (SIZE / CELLS) - SIZE / 2 });
  });

  // arrow boards, pointing the way the corner goes
  const arrows = (() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#16130f'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#ff6a13';
    for (const x of [22, 96, 170]) { g.beginPath(); for (const [px, py] of [[0, 14], [26, 14], [64, 64], [26, 114], [0, 114], [38, 64]]) g.lineTo(x + px, py); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const boards = [[], []];
  for (let s = 0, next = 0; s < world.length; s += 1) {
    const bend = world.curveAt(s + 9); // so the first one stands before the corner
    if (Math.abs(bend) < 0.032 || s < next) continue;
    next = s + 6.5;
    const { pos, tan } = world.pointAt(s, -Math.sign(bend) * TRACK_WIDTH * 0.84);
    for (const l of [0.6, 0.68, 0.76]) pos.y = Math.max(pos.y, world.pointAt(s, -Math.sign(bend) * TRACK_WIDTH * l).pos.y); // clear of the bank in front
    if (!clear(pos.x, pos.z, s)) continue;
    // turned half way between facing the riders and facing the track
    o.position.set(pos.x, pos.y + 0.75, pos.z);
    o.rotation.set(0, Math.atan2(-tan.x, -tan.z) + Math.sign(bend) * 0.6, 0);
    o.scale.set(2.3, 1.15, 1);
    o.updateMatrix();
    boards[bend > 0 ? 0 : 1].push(o.matrix.clone());
  }
  boards.forEach((list, left) => {
    const g = new THREE.PlaneGeometry(1, 1), uv = g.attributes.uv;
    if (left) for (let i = 0; i < 4; i++) uv.setX(i, 1 - uv.getX(i));
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ map: arrows, roughness: 0.7, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: arrows, emissiveIntensity: 0.25 }), Math.max(1, list.length));
    mesh.count = list.length;
    list.forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    scene.add(mesh);
  });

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
      for (const c of cells) if (c.full) c.mesh.count = c.kind === 'post' ? c.full : Math.max(1, Math.round(c.full * q.scenery));
    },
    /** Hides cells that are lost in the haze, or whose things are too small to see from here. */
    cull(camera) {
      const reach = { grass: distance * 0.22, pebble: 40, post: distance * 0.4, tape: distance * 0.6 };
      for (const c of cells) c.mesh.visible = Math.hypot(c.x - camera.x, c.z - camera.z) < (reach[c.kind] ?? distance) + (SIZE / CELLS) * 0.75;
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
