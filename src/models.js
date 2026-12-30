// Procedural vehicles and riders. Each returns { root, body, wheels, mudMats }.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const MUD = new THREE.Color(0x3b2616);
const cache = new Map();
/** Shared materials, so identical parts can be merged into one draw call. */
const std = (color, roughness = 0.6, metalness = 0.1) => {
  const key = `${color} ${roughness} ${metalness}`;
  if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  return cache.get(key);
};

/** Merges the meshes under `group` (not under nested groups in `keep`) by material. */
function bake(group, keep = []) {
  group.updateMatrixWorld(true);
  const toLocal = group.matrixWorld.clone().invert();
  const byMaterial = new Map(), used = [];
  const visit = (node) => {
    for (const child of node.children) {
      if (keep.includes(child)) continue;
      if (child.isMesh) {
        const add = (matrix) => {
          let g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
          g.applyMatrix4(matrix);
          if (!byMaterial.has(child.material)) byMaterial.set(child.material, []);
          byMaterial.get(child.material).push(g);
        };
        const world = toLocal.clone().multiply(child.matrixWorld);
        if (child.isInstancedMesh) {
          const m = new THREE.Matrix4();
          for (let i = 0; i < child.count; i++) { child.getMatrixAt(i, m); add(world.clone().multiply(m)); }
        } else add(world);
        used.push(child);
      } else visit(child);
    }
  };
  visit(group);
  used.forEach((m) => m.removeFromParent());
  for (const [material, list] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
}
const paint = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 });

function box(parent, mat, w, h, d, x, y, z, rx = 0, radius = 0.06) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2.1, h / 2.1, d / 2.1)), mat);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
const UP = new THREE.Vector3(0, 1, 0);
function tube(parent, mat, a, b, radius, endRadius = radius) {
  const va = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(va), len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(endRadius, radius, len, 8), mat);
  m.position.copy(va).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

function makeWheel(radius, width, rimColor, lugs) {
  const spin = new THREE.Group();
  const rubber = std(0x141210, 0.95, 0);
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(radius - width * 0.36, width * 0.36, 10, 28), rubber);
  tyre.rotation.y = Math.PI / 2;
  tyre.scale.z = 1.3;
  tyre.castShadow = true;
  spin.add(tyre);
  const lug = new THREE.InstancedMesh(new THREE.BoxGeometry(width * 0.95, radius * 0.11, radius * 0.11), rubber, lugs);
  const o = new THREE.Object3D();
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * Math.PI * 2;
    o.position.set(0, Math.cos(a) * radius * 0.97, Math.sin(a) * radius * 0.97);
    o.rotation.set(a, (i % 2 ? 0.3 : -0.3), 0);
    o.updateMatrix();
    lug.setMatrixAt(i, o.matrix);
  }
  lug.castShadow = true;
  spin.add(lug);
  const rim = std(rimColor, 0.35, 0.9);
  const hubR = radius - width * 0.6;
  if (width < 0.2) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI;
      const c = Math.cos(a) * (radius - width * 0.5), s = Math.sin(a) * (radius - width * 0.5);
      tube(spin, rim, [0, c, s], [0, -c, -s], 0.008);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius - width * 0.75, 0.018, 6, 28), rim);
    ring.rotation.y = Math.PI / 2;
    spin.add(ring);
    tube(spin, rim, [-0.08, 0, 0], [0.08, 0, 0], 0.05);
  } else {
    tube(spin, std(0x1b1b1d, 0.5, 0.7), [-width * 0.36, 0, 0], [width * 0.36, 0, 0], hubR);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        tube(spin, rim, [side * width * 0.4, 0, 0], [side * width * 0.4, Math.cos(a) * hubR * 0.9, Math.sin(a) * hubR * 0.9], hubR * 0.11);
      }
      tube(spin, rim, [side * width * 0.3, 0, 0], [side * width * 0.5, 0, 0], hubR * 0.25);
    }
  }
  bake(spin);
  const root = new THREE.Group(); // steered; `spin` rolls inside it
  root.add(spin);
  return { root, spin };
}

function makeRider(body, color) {
  const rider = new THREE.Group();
  const suit = std(color, 0.82, 0), dark = std(0x17171a, 0.85);
  const helmet = paint(color);
  for (const s of [-1, 1]) {
    tube(rider, suit, [s * 0.13, 0.55, -0.22], [s * 0.2, 0.42, 0.2], 0.1, 0.075);   // thigh
    tube(rider, dark, [s * 0.2, 0.42, 0.2], [s * 0.2, -0.04, 0.02], 0.07, 0.055);   // shin
    box(rider, dark, 0.13, 0.16, 0.26, s * 0.21, -0.08, 0.06);                      // boot
    tube(rider, suit, [s * 0.2, 1.08, 0.08], [s * 0.34, 0.9, 0.24], 0.07, 0.05);    // upper arm
    tube(rider, suit, [s * 0.34, 0.9, 0.24], [s * 0.3, 0.76, 0.52], 0.05, 0.038);   // forearm
    box(rider, dark, 0.1, 0.08, 0.1, s * 0.3, 0.75, 0.55);                          // glove
  }
  tube(rider, suit, [0, 0.55, -0.22], [0, 1.1, 0.08], 0.14, 0.21);                  // torso
  box(rider, dark, 0.34, 0.3, 0.14, 0, 0.93, 0.13, 0.5, 0.06);                      // chest armour
  // motocross helmet: shell, dark goggle port, jutting chin and long peak
  const head = new THREE.Group();
  head.position.set(0, 1.33, 0.18);
  head.rotation.x = 0.12;
  const gloss = std(0x05070a, 0.08, 0.95);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.165, 24, 16), helmet);
  shell.scale.set(0.95, 1, 1.12);
  shell.castShadow = true;
  head.add(shell);
  const port = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 10, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.37, Math.PI * 0.24), gloss);
  port.scale.set(0.97, 1, 1.15);
  head.add(port);
  box(head, helmet, 0.17, 0.085, 0.2, 0, -0.1, 0.14, 0.3, 0.035);
  box(head, dark, 0.11, 0.03, 0.02, 0, -0.1, 0.245, 0.3, 0.005);
  box(head, helmet, 0.22, 0.022, 0.24, 0, 0.14, 0.16, -0.16, 0.008);
  box(head, dark, 0.04, 0.02, 0.26, 0, 0.165, -0.02, 0, 0.006);
  // neck brace, jersey panel, knee guards
  box(rider, dark, 0.3, 0.07, 0.24, 0, 1.16, 0.1, 0.45, 0.03);
  box(rider, std(0xe9e4d8, 0.7), 0.24, 0.17, 0.04, 0, 0.93, -0.11, 0.5, 0.015);
  for (const s of [-1, 1]) box(rider, dark, 0.11, 0.17, 0.11, s * 0.2, 0.4, 0.22, -0.3, 0.04);
  rider.add(head);
  bake(rider);
  body.add(rider);
  return rider;
}

function makeBike(spec, riderColor) {
  const body = new THREE.Group();
  const plastic = paint(spec.color), frame = std(0x222428, 0.45, 0.8), metal = std(0x8a8d92, 0.35, 0.9);
  const black = std(0x151517, 0.8);
  const hz = spec.base / 2, r = spec.wheelR;
  const electric = spec.sound === 'electric';
  const k = spec.base / 1.48;
  for (const s of [-0.09, 0.09]) {
    tube(body, frame, [s, 0.52 * k, 0.42 * k], [s, -0.02, 0.12 * k], 0.032);
    tube(body, frame, [s, -0.02, 0.12 * k], [s, 0.05, -0.2 * k], 0.032);
    tube(body, frame, [s, 0.05, -0.2 * k], [s, 0.52 * k, -0.5 * k], 0.028);
    tube(body, frame, [s, 0.45 * k, -0.2 * k], [s, 0.52 * k, 0.42 * k], 0.028);
    tube(body, metal, [s, 0.02, -0.16 * k], [s, 0, -hz], 0.035);          // swingarm
    tube(body, metal, [s * 1.15, 0, hz], [s * 1.15, 0.45 * k, hz - 0.16], 0.035); // fork lower
    tube(body, frame, [s * 1.15, 0.45 * k, hz - 0.16], [s * 1.15, 0.78 * k, hz - 0.28], 0.048); // fork upper
  }
  if (electric) {
    box(body, black, 0.24, 0.42 * k, 0.4 * k, 0, 0.22 * k, 0.04);         // battery
    tube(body, metal, [-0.13, 0.02, -0.08], [0.13, 0.02, -0.08], 0.12);   // motor
    box(body, plastic, 0.27, 0.07, 0.3 * k, 0, 0.45 * k, 0.04);
  } else {
    box(body, metal, 0.22, 0.24, 0.26, 0, 0.06, 0.03);                    // cases
    for (let i = 0; i < 6; i++) box(body, metal, 0.22 - i * 0.008, 0.018, 0.2, 0, 0.21 + i * 0.033, 0.07, -0.12, 0.005);
    tube(body, std(0x9c6b3f, 0.3, 0.95), [0.08, 0.3, 0.2], [0.15, 0.04, 0.3], 0.035, 0.07); // expansion pipe
    tube(body, std(0x9c6b3f, 0.3, 0.95), [0.15, 0.04, 0.3], [0.16, 0.2, -0.3], 0.07, 0.035);
    tube(body, metal, [0.16, 0.2, -0.3], [0.16, 0.45, -0.68], 0.045);
  }
  box(body, plastic, 0.3, 0.22, 0.44 * k, 0, 0.53 * k, 0.24 * k, -0.18, 0.1);   // tank shrouds
  box(body, black, 0.17, 0.09, 0.66 * k, 0, 0.6 * k, -0.22 * k, 0.04);          // seat
  box(body, plastic, 0.22, 0.05, 0.46 * k, 0, 0.62 * k, -0.62 * k, 0.22);       // rear fender
  box(body, plastic, 0.24, 0.04, 0.5 * k, 0, r + 0.14, hz + 0.05, -0.08);       // front fender
  box(body, plastic, 0.24, 0.28, 0.06, 0, 0.72 * k, hz - 0.22, -0.35);          // number plate
  tube(body, black, [-0.38, 0.86 * k, hz - 0.32], [0.38, 0.86 * k, hz - 0.32], 0.022); // bars
  bake(body);
  const rider = makeRider(body, riderColor);
  rider.scale.setScalar(0.94 + 0.06 * k);
  rider.position.set(0, 0.04, -0.02);
  return { body, rider, mats: [plastic] };
}

function makeTruck(spec) {
  const body = new THREE.Group();
  const [w, h, l] = spec.size;
  const mat = paint(spec.color), black = std(0x141416, 0.7, 0.2), glass = std(0x0b1015, 0.05, 0.9);
  const metal = std(0x74777c, 0.35, 0.9);
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1c9, emissiveIntensity: 5 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1800, emissiveIntensity: 2.5 });
  const y = spec.wheelR * 0.55;
  box(body, black, w * 0.72, 0.28, l * 0.94, 0, y - 0.1, 0);                        // chassis
  box(body, mat, w, h * 0.55, l * 0.36, 0, y + h * 0.28, l * 0.3, 0.03, 0.18);      // hood
  box(body, mat, w, h * 0.62, l * 0.3, 0, y + h * 0.3, -0.02, 0, 0.14);             // cab lower
  box(body, glass, w * 0.9, h * 0.6, l * 0.27, 0, y + h * 0.88, -0.05, 0, 0.2);     // glasshouse
  box(body, mat, w * 0.92, 0.12, l * 0.22, 0, y + h * 1.2, -0.11, 0, 0.05);         // roof
  for (const s of [-1, 1]) {
    tube(body, mat, [s * w * 0.45, y + h * 0.6, l * 0.12], [s * w * 0.43, y + h * 1.18, l * 0.0], 0.06);
    box(body, mat, 0.14, h * 0.45, l * 0.3, s * (w / 2 - 0.07), y + h * 0.3, -l * 0.31); // bed sides
    for (const z of [spec.base / 2, -spec.base / 2]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(spec.wheelR * 1.12, 0.13, 6, 16, Math.PI), black);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(s * (w / 2 + 0.06), 0.05, z);
      arch.castShadow = true;
      body.add(arch);
      tube(body, metal, [s * w * 0.3, y, z * 0.75], [s * (spec.track / 2 - spec.wheelW * 0.4), 0, z], 0.07); // links
      tube(body, std(0xd9a400, 0.4, 0.6), [s * w * 0.36, y + 0.3, z], [s * (spec.track / 2 - 0.4), 0.02, z], 0.08); // coilover
    }
    box(body, lamp, 0.42, 0.14, 0.06, s * w * 0.33, y + h * 0.34, l * 0.485);
    box(body, tail, 0.22, 0.14, 0.06, s * w * 0.4, y + h * 0.36, -l * 0.47);
    tube(body, metal, [s * w * 0.36, y + h * 0.4, -l * 0.17], [s * w * 0.36, y + h * 1.55, -l * 0.17], 0.09); // stacks
  }
  box(body, black, w * 0.55, h * 0.3, 0.08, 0, y + h * 0.3, l * 0.485);             // grille
  box(body, black, w * 1.02, 0.26, 0.3, 0, y - 0.02, l * 0.48);                     // bumper
  box(body, mat, w, h * 0.45, 0.14, 0, y + h * 0.3, -l * 0.455);                    // tailgate
  box(body, black, w * 0.6, 0.1, 0.14, 0, y + h * 1.32, 0.04);                      // light bar
  for (let i = -2; i <= 2; i++) box(body, lamp, 0.14, 0.09, 0.05, i * w * 0.11, y + h * 1.33, 0.13);
  bake(body);
  return { body, mats: [mat] };
}

export function makeVehicle(spec, { color, riderColor } = {}) {
  const s = color === undefined ? spec : { ...spec, color };
  const bike = s.kind === 'bike';
  const built = bike ? makeBike(s, riderColor ?? s.color) : makeTruck(s);
  const root = new THREE.Group();   // physics transform
  const lean = new THREE.Group();   // bike bank and whip
  lean.add(built.body);
  root.add(lean);
  const hz = s.base / 2, hx = s.track / 2;
  const mounts = bike ? [[0, hz], [0, -hz]] : [[-hx, hz], [hx, hz], [-hx, -hz], [hx, -hz]];
  const rimColor = bike ? 0xc9a227 : 0x9da1a8;
  const wheels = mounts.map(([x, z]) => {
    const w = makeWheel(s.wheelR, s.wheelW, rimColor, bike ? 30 : 18);
    w.root.position.set(x, 0, z);
    lean.add(w.root);
    return w;
  });
  const base = built.mats.map((m) => m.color.clone());
  let dirt = 0;
  return {
    root, lean, body: built.body, rider: built.rider, wheels,
    dirty(amount) {
      dirt = amount === 0 ? 0 : Math.min(0.8, dirt + amount);
      built.mats.forEach((m, i) => {
        m.color.copy(base[i]).lerp(MUD, dirt);
        m.roughness = 0.28 + dirt * 0.6;
        m.clearcoat = 1 - dirt;
      });
    },
  };
}

/** Copy physics state onto the meshes. */
export function syncModel(model, v) {
  model.root.position.copy(v.pos);
  model.root.quaternion.copy(v.quat);
  // bank about the contact patch and add the whip
  const lean = model.lean, drop = v.spec.wheelR;
  lean.rotation.set(0, -v.whip * 0.85, -v.lean - v.whip * 0.55);
  lean.position.set(Math.sin(v.lean) * drop, (Math.cos(v.lean) - 1) * drop, 0);
  v.wheels.forEach((w, i) => {
    const m = model.wheels[i];
    m.root.position.y = w.comp - v.spec.rest * 0.5;
    m.root.rotation.y = w.front ? -v.steer : 0;
    m.spin.rotation.x = w.spin;
  });
  if (model.rider) {
    const back = v.wheelie > 0 ? -0.18 : 0;
    model.rider.position.z += (-0.02 + back - model.rider.position.z) * 0.1;
    model.rider.rotation.z = v.whip * 0.3;
  }
}
