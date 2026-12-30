// Sky, lights, terrain mesh with live ruts, puddle water, trees and trackside props.
import * as THREE from 'three';
import { N, CELL, HALF, SIZE, TRACK_WIDTH } from './world.js';
import { fbm, noise, rng, lerp, smooth, clamp } from './noise.js';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.42, 0.35).normalize();
const HORIZON = new THREE.Color(0xc4a183);

export function buildSky(scene) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: SUN_DIR }, horizon: { value: HORIZON } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 sunDir; uniform vec3 horizon; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float clouds(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<5;i++){ s += a*n(p); p *= 2.1; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          vec3 col = mix(horizon, vec3(0.13, 0.2, 0.33), pow(y, 0.55));
          float sun = max(dot(d, sunDir), 0.0);
          float c = smoothstep(0.42, 0.78, clouds(d.xz / (y + 0.12) * 1.3));
          vec3 cloudCol = mix(vec3(0.1, 0.11, 0.14), vec3(1.0, 0.62, 0.36), pow(sun, 3.0) * 0.85 + 0.08);
          col = mix(col, cloudCol, c * smoothstep(0.0, 0.12, y) * 0.92);
          col += vec3(1.0, 0.55, 0.2) * pow(sun, 12.0) * 0.55 + vec3(1.0, 0.8, 0.55) * pow(sun, 900.0) * 14.0 * (1.0 - c);
          col = mix(horizon, col, smoothstep(-0.02, 0.09, d.y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
  sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(HORIZON.clone().multiplyScalar(0.82), 0.0058);

  const hemi = new THREE.HemisphereLight(0x8fa9d6, 0x3a2a1c, 1.15);
  const sun = new THREE.DirectionalLight(0xffc28a, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);
  return { sky, sun, hemi };
}

/** Tileable grit used as a bump map and roughness variation. */
function gritTexture() {
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(size, size), r = rng(7);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // blend four offset samples so the tile has no seam
      const u = x / size, v = y / size;
      const s = (a, b) => fbm(a * 14 + 5, b * 14 + 9, 4);
      const t = lerp(lerp(s(u, v), s(u - 1, v), u), lerp(s(u, v - 1), s(u - 1, v - 1), u), v);
      const c = clamp(t * 270 + (r() - 0.5) * 55, 0, 255);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function buildTerrain(scene, world) {
  const CHUNK = 55;
  const chunks = [];
  const grit = gritTexture();

  // tyre ruts are painted into a mask: darker, wetter ground where wheels have been
  const RUT = 2048;
  const rutCanvas = document.createElement('canvas');
  rutCanvas.width = rutCanvas.height = RUT;
  const rutCtx = rutCanvas.getContext('2d');
  rutCtx.fillStyle = '#000';
  rutCtx.fillRect(0, 0, RUT, RUT);
  const rutTex = new THREE.CanvasTexture(rutCanvas);
  rutTex.flipY = false;
  rutTex.anisotropy = 8;

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, bumpMap: grit, bumpScale: 3.5 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rutMap = { value: rutTex };
    shader.uniforms.gritMap = { value: grit };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wet; varying float vWet; varying vec2 vGround;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vWet = wet; vGround = position.xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rutMap; uniform sampler2D gritMap; varying float vWet; varying vec2 vGround;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rut = texture2D(rutMap, vGround / ${SIZE.toFixed(1)} + 0.5).r;
        float g1 = texture2D(gritMap, vGround * 0.19).r;
        float g2 = texture2D(gritMap, vGround * 0.027).r;
        float wetness = clamp(vWet * 0.85 + rut * 0.6 + smoothstep(0.56, 0.7, g2) * 0.35, 0.0, 1.0);
        diffuseColor.rgb *= (0.55 + g1 * 0.9) * (0.75 + g2 * 0.5) * (1.0 - wetness * 0.45);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.96, 0.16, smoothstep(0.25, 0.95, wetness) * smoothstep(0.25, 0.6, 1.0 - g1));`);
  };

  const dirt = new THREE.Color(0x6e4a2c), mudC = new THREE.Color(0x35200f), grass = new THREE.Color(0x4a5424);
  const dry = new THREE.Color(0x8a7040), rock = new THREE.Color(0x5b534a), c = new THREE.Color();

  for (let cz = 0; cz < (N - 1) / CHUNK; cz++) {
    for (let cx = 0; cx < (N - 1) / CHUNK; cx++) {
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      const geo = new THREE.PlaneGeometry(CHUNK * CELL, CHUNK * CELL, CHUNK, CHUNK);
      geo.rotateX(-Math.PI / 2);
      geo.translate((x0 + CHUNK / 2) * CELL - HALF, 0, (z0 + CHUNK / 2) * CELL - HALF);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3), wet = new Float32Array(pos.count);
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
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('wet', new THREE.BufferAttribute(wet, 1));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      scene.add(mesh);
      chunks.push({ geo, indices, x0, z0 });
    }
  }

  let rutDirty = false, timer = 0;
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
    update(dt) {
      timer += dt;
      if (timer < 0.15) return;
      timer = 0;
      if (rutDirty) { rutTex.needsUpdate = true; rutDirty = false; }
      if (!world.dirty.size) return;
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

export function buildProps(scene, world) {
  const r = rng(42), o = new THREE.Object3D(), col = new THREE.Color();
  const scatter = (mesh, count, minOffset, maxOffset, place) => {
    let n = 0;
    for (let tries = 0; n < count && tries < count * 12; tries++) {
      const x = (r() - 0.5) * (SIZE - 8), z = (r() - 0.5) * (SIZE - 8);
      const d = world.project(x, z).offset;
      if (d < minOffset || d > maxOffset) continue;
      place(x, world.heightAt(x, z), z);
      o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix);
      mesh.setColorAt(n, col);
      n++;
    }
    mesh.count = n;
    mesh.castShadow = true;
    scene.add(mesh);
  };

  // pines: three stacked cones merged by instancing one mesh per tier
  const needles = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x33241a, roughness: 1 });
  const TREES = 1100;
  const tiers = [[2.3, 2.6, 2.8], [2.0, 2.4, 3.9], [1.65, 2.3, 5.0], [1.3, 2.1, 6.1], [0.95, 2.0, 7.2]].map(([rad, h, y], tier) => {
    const g = new THREE.ConeGeometry(rad, h, 16, 3, true);
    const p = g.attributes.position, jag = rng(100 + tier);
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > h * 0.45) continue;
      const k = 0.62 + jag() * 0.7;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) + (jag() - 0.6) * 0.45, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    g.translate(0, y, 0);
    return new THREE.InstancedMesh(g, needles, TREES);
  });
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 3.4, 6);
  trunkGeo.translate(0, 1.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, TREES);
  let n = 0;
  scatter(trunks, TREES, TRACK_WIDTH + 2, 999, (x, y, z) => {
    o.position.set(x, y - 0.2, z);
    o.rotation.set((r() - 0.5) * 0.08, r() * 6, (r() - 0.5) * 0.08);
    o.scale.setScalar(0.7 + r() * 0.9);
    o.updateMatrix();
    col.set(0x33241a);
    const green = new THREE.Color().setHSL(0.24 + r() * 0.08, 0.34, 0.07 + r() * 0.06);
    for (const t of tiers) { t.setMatrixAt(n, o.matrix); t.setColorAt(n, green); }
    col.setRGB(1, 1, 1);
    n++;
  });
  for (const t of tiers) { t.count = n; t.castShadow = true; scene.add(t); }

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), 500);
  scatter(rocks, 500, TRACK_WIDTH, 80, (x, y, z) => {
    o.position.set(x, y, z);
    o.rotation.set(r() * 3, r() * 6, r() * 3);
    const s = 0.2 + r() * r() * 1.8;
    o.scale.set(s, s * 0.65, s * 1.2);
    col.setHSL(0.07, 0.12, 0.16 + r() * 0.18);
  });

  const pebbles = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.75 }), 3500);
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
  const blade = new THREE.ConeGeometry(0.09, 0.55, 4);
  blade.translate(0, 0.25, 0);
  const grass = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ roughness: 1 }), 9000);
  scatter(grass, 9000, TRACK_WIDTH * 0.8, 45, (x, y, z) => {
    o.position.set(x, y - 0.05, z);
    o.rotation.set((r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5);
    o.scale.set(1 + r(), 0.6 + r(), 1 + r());
    col.setHSL(0.13 + r() * 0.1, 0.45, 0.14 + r() * 0.14);
  });
  grass.castShadow = false;

  // course markers along both edges
  const tyreGeo = new THREE.TorusGeometry(0.42, 0.18, 8, 14);
  tyreGeo.rotateX(Math.PI / 2);
  const tyres = new THREE.InstancedMesh(tyreGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), 220);
  let t = 0;
  for (let s = 0; s < world.length && t < 219; s += 12) {
    for (const side of [-1, 1]) {
      const { pos } = world.pointAt(s, side * TRACK_WIDTH * 0.68);
      o.position.set(pos.x, pos.y + 0.18, pos.z);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      tyres.setMatrixAt(t, o.matrix);
      tyres.setColorAt(t, col.set((t >> 1) % 2 ? 0xd9d2c4 : 0xc2410c));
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
    b.castShadow = true;
    g.add(b);
    g.position.copy(pos);
    g.rotation.y = Math.atan2(tan.x, tan.z);
    scene.add(g);
  };
  gate(0, 'OFF-ROAD BEASTS');
  gate(world.length * 0.475, 'SEND IT');
  gate(world.length * 0.845, 'THE SWAMP');

  // standing water in the deepest part of each mud pit
  const water = new THREE.MeshStandardMaterial({ color: 0x241708, roughness: 0.04, metalness: 0.75, transparent: true, opacity: 0.82 });
  for (const m of world.MUD) {
    for (let i = 0; i < 7; i++) {
      const s = m.at * world.length + (r() - 0.5) * m.len * 0.6;
      const { pos } = world.pointAt(s, (r() - 0.5) * TRACK_WIDTH * 0.7);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.2 + r() * 2.2, 18), water);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(pos.x, pos.y + 0.05 + i * 0.002, pos.z);
      disc.scale.y = 0.55 + r() * 0.5;
      disc.rotation.z = r() * 6;
      disc.receiveShadow = true;
      scene.add(disc);
    }
  }
}
