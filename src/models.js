// Puts the bikes and riders together and copies the physics onto their moving parts.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BIKES, assemble, createSkin, paintGeometry } from './bikes.js';
import { clamp, lerp } from './noise.js';

/** Shapes on this layer are only seen by the sun. */
export const SHADOW_LAYER = 2;
/** The share of the way to go in `dt` seconds when closing in at `rate` per second, whatever the frame rate. */
const toward = (rate, dt) => 1 - Math.exp(-rate * dt);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ---------- riders ----------
const linear = (hex, ...surface) => { const c = new THREE.Color(hex); return ['', c.r, c.g, c.b, ...surface]; };
/** Collects shapes with their own colours and joins them into one geometry. */
function sculpt() {
  const list = [], o = new THREE.Object3D();
  const add = (g, look, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    paintGeometry(g, () => look);
    list.push(g);
  };
  return {
    add,
    box: (look, w, h, d, r, ...at) => add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), look, ...at),
    /** A limb along +Y: [height, half width, half depth] rings, rounded at both ends. */
    limb(look, rings, ...at) {
      const g = new THREE.LatheGeometry(rings.map(([y, r]) => new THREE.Vector2(r, y)), 14);
      const p = g.attributes.position;
      const depth = (y) => { for (let i = 1; i < rings.length; i++) if (y <= rings[i][0] + 1e-6) { const [a, b] = [rings[i - 1], rings[i]]; const t = (y - a[0]) / (b[0] - a[0] || 1); return lerp((a[2] ?? a[1]) / (a[1] || 1), (b[2] ?? b[1]) / (b[1] || 1), clamp(t, 0, 1)); } return 1; };
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * depth(p.getY(i)));
      g.computeVertexNormals();
      add(g, look, ...at);
    },
    done: () => mergeGeometries(list),
  };
}

const ARM = [0.29, 0.29], LEG = [0.43, 0.43], SHOULDER = 0.425;
const KIT = 0xff00fe; // stands in for the colour of the kit, filled in per rider
/** Parts of the table that moves a bike: the rider's come first. */
const TORSO = 0, HEAD = 1, LIMBS = [2, 7], RIDER_PARTS = 12; // per side: upper arm, forearm, thigh, shin, boot

/** The rider's shape, in [near, far, shadow] detail. Built once; every rider shares it apart from the kit's colour. */
let suit = null;
function sewRider() {
  const kit = linear(KIT, 0.8, 0, 0), trousers = linear(0x2a2b31, 0.85, 0, 0), dark = linear(0x15161a, 0.82, 0, 0), pale = linear(0xe9e4d8, 0.75, 0, 0);
  const shell = linear(KIT, 0.22, 0.1, 0), lens = linear(0x0b1018, 0.12, 0.9, 0), boot = linear(0x1c1c20, 0.55, 0.1, 0);
  const list = [], piece = (geometry, part) => list.push({ geometry: mergeVertices(geometry, 1e-4), part });

  // upper body, from the hips; the head keeps looking down the track
  let s = sculpt();
  s.limb(dark, [[-0.1, 0.02], [-0.08, 0.12, 0.1], [0, 0.165, 0.125], [0.09, 0.15, 0.115], [0.12, 0.13, 0.1]]);
  s.limb(kit, [[0.05, 0.145, 0.112], [0.16, 0.15, 0.115], [0.28, 0.178, 0.125], [0.39, 0.192, 0.12], [0.45, 0.17, 0.1], [0.5, 0.085, 0.075], [0.53, 0.06, 0.06]]);
  s.box(dark, 0.27, 0.25, 0.07, 0.03, 0, 0.32, 0.095);          // chest armour
  s.box(pale, 0.13, 0.05, 0.02, 0.008, 0, 0.35, 0.128);
  s.box(pale, 0.23, 0.17, 0.02, 0.008, 0, 0.31, -0.118, 0.05);  // panel on the back
  s.box(dark, 0.25, 0.055, 0.23, 0.025, 0, 0.5, 0.0, 0.15);     // neck brace
  for (const x of [-1, 1]) s.add(new THREE.SphereGeometry(0.066, 14, 10), kit, x * 0.185, 0.425, 0);
  piece(s.done(), TORSO);
  s = sculpt();
  const skull = new THREE.SphereGeometry(0.126, 28, 20);
  skull.scale(0.95, 1.02, 1.14);
  s.add(skull, shell);
  const port = new THREE.SphereGeometry(0.13, 24, 10, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.38, Math.PI * 0.21);
  port.scale(0.97, 1.02, 1.17);
  s.add(port, lens);
  s.box(shell, 0.17, 0.078, 0.13, 0.036, 0, -0.082, 0.095, 0.12);     // chin bar and its vent
  s.box(dark, 0.1, 0.034, 0.02, 0.008, 0, -0.084, 0.154, 0.12);
  s.box(shell, 0.2, 0.016, 0.17, 0.007, 0, 0.098, 0.135, -0.2);       // peak
  s.box(dark, 0.075, 0.012, 0.16, 0.005, 0, 0.109, 0.14, -0.2);
  s.box(dark, 0.075, 0.03, 0.19, 0.012, 0, 0.115, -0.02);
  for (const x of [-1, 1]) s.box(pale, 0.012, 0.03, 0.12, 0.005, x * 0.117, -0.03, -0.02, -0.25);
  piece(s.done(), HEAD);

  s = sculpt();
  s.limb(kit, [[-0.05, 0.01], [-0.03, 0.05], [0.05, 0.057], [0.18, 0.05], [ARM[0], 0.044], [ARM[0] + 0.03, 0.02]]);
  const upperArm = s.done();
  s = sculpt();
  s.limb(kit, [[-0.03, 0.02], [0, 0.044], [0.08, 0.046], [0.2, 0.034], [0.225, 0.033]]);
  s.box(dark, 0.075, 0.12, 0.05, 0.02, 0, 0.06, -0.026);                // elbow guard
  s.limb(dark, [[0.2, 0.034], [0.215, 0.037], [0.24, 0.036]]);
  s.box(dark, 0.088, 0.06, 0.052, 0.022, 0, 0.262, 0.004);              // glove, wrapped over the grip
  s.box(dark, 0.082, 0.03, 0.06, 0.013, 0, 0.297, 0.018);
  const forearm = s.done();
  s = sculpt();
  s.limb(trousers, [[-0.06, 0.02], [-0.03, 0.082, 0.09], [0.06, 0.088, 0.096], [0.25, 0.072, 0.08], [LEG[0], 0.058, 0.062], [LEG[0] + 0.04, 0.03]]);
  s.box(kit, 0.07, 0.17, 0.02, 0.008, 0.0, 0.2, 0.074, -0.06);
  const thigh = s.done();
  s = sculpt();
  s.limb(trousers, [[-0.03, 0.03], [0, 0.058, 0.062], [0.1, 0.06, 0.064], [0.16, 0.056]]);
  s.box(dark, 0.105, 0.17, 0.07, 0.03, 0, 0.03, 0.04);                  // knee guard
  s.limb(boot, [[0.12, 0.06], [0.14, 0.069], [0.3, 0.056], [LEG[1], 0.05, 0.056], [LEG[1] + 0.03, 0.03]]);
  s.box(pale, 0.07, 0.17, 0.02, 0.008, 0, 0.25, 0.058, 0.05);
  const shin = s.done();
  s = sculpt();
  s.box(boot, 0.09, 0.085, 0.26, 0.035, 0, -0.045, 0.065, 0.06); // from the ankle
  s.box(dark, 0.094, 0.022, 0.275, 0.008, 0, -0.08, 0.065, 0.06);
  const foot = s.done();
  for (const first of LIMBS) [upperArm, forearm, thigh, shin, foot].forEach((g, k) => piece(g, first + k));
  return assemble(list, [1, 0.3, 0.12]);
}

function makeRider(body, head, color) {
  suit ??= sewRider();
  // dye the kit
  const from = linear(KIT), to = linear(color), code = (l) => [1, 2, 3].map((i) => Math.floor(Math.sqrt(l[i]) * 255)), [a, b] = [code(from), code(to)];
  const tint = suit[0].attributes.tint.clone();
  for (let i = 0; i < tint.count; i++) if (a.every((v, k) => tint.array[i * 4 + k] === v)) tint.array.set(b, i * 4);
  const shapes = suit.map((g) => { const c = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'surface']) c.setAttribute(n, g.attributes[n]); c.setAttribute('tint', tint); c.setIndex(g.index); return c; });

  const rider = new THREE.Group(), bones = [];
  const bone = (part, parent = rider) => { const o = new THREE.Object3D(); parent.add(o); bones[part] = o; return o; };
  const torso = bone(TORSO), skull = bone(HEAD, torso);
  torso.rotation.order = 'ZYX'; // bend forward first, then roll about the length of the bike
  skull.position.set(0, 0.63, 0.035);
  const [px, py, pz] = head.peg;
  const limbs = [-1, 1].map((x, i) => ({
    x, arm: [bone(LIMBS[i]), bone(LIMBS[i] + 1)], leg: [bone(LIMBS[i] + 2), bone(LIMBS[i] + 3)], boot: bone(LIMBS[i] + 4),
    ankle: V(x * px, py + 0.1, pz - 0.02), shoulder: V(x * 0.185, SHOULDER, 0), hip: V(x * 0.09, -0.01, 0.02),
  }));
  body.add(rider);
  const seat = head.seat[2];
  return {
    rider, torso, skull, limbs, bones, shapes, hips: V(0, seat[1] + 0.1, seat[2] - 0.02),
    pose: { stand: 0, bob: 0, bobSpeed: 0, push: 0, climb: 0, back: 0, lag: 0, leg: 0, look: 0, whip: 0 },
  };
}

const boot = V(), a_ = V(), b_ = V(), pole = V(), mid = V(), side = V(), front = V(), basis = new THREE.Matrix4();
function aim(mesh, from, to) {
  a_.subVectors(to, from).normalize();
  side.crossVectors(a_, front.copy(pole)).normalize();
  front.crossVectors(side, a_);
  mesh.position.copy(from);
  mesh.quaternion.setFromRotationMatrix(basis.makeBasis(side, a_, front));
}
/** Two-bone reach from `from` to `to`, bending towards `pole`. */
function reach([first, second], [l1, l2], from, to) {
  b_.subVectors(to, from);
  const d = Math.min(b_.length(), (l1 + l2) * 0.999);
  b_.normalize();
  pole.addScaledVector(b_, -pole.dot(b_)).normalize();
  const along = (d * d + l1 * l1 - l2 * l2) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  mid.copy(from).addScaledVector(b_, along).addScaledVector(pole, out);
  aim(first, from, mid);
  aim(second, mid, to);
}

// ---------- chain ----------
/** One link: two side plates and a roller. Every other link is widened to wrap its neighbours. */
function linkGeometry(pitch, plates) {
  const s = sculpt(), steel = linear(0x8d8a84, 0.32, 1, 0);
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.0052, Math.PI / 2, Math.PI * 1.5, false);
  shape.absarc(pitch, 0, 0.0052, -Math.PI / 2, Math.PI / 2, false);
  for (const x of [-0.0048, 0.0036]) s.add(new THREE.ExtrudeGeometry(shape, { depth: 0.0013, bevelEnabled: false, curveSegments: 2 }), plates, x, 0, 0, 0, -Math.PI / 2);
  s.add(new THREE.CylinderGeometry(0.0036, 0.0036, 0.0125, 6), steel, 0, 0, 0, 0, 0, Math.PI / 2);
  return s.done();
}

function makeChain(head, parent, material) {
  const cog = head.parts.cog.pivot, axle = head.parts.wheel_rear.pivot, { front: r0, rear: r1, y: x } = head.chain;
  const c0 = new THREE.Vector2(cog[2], cog[1]), c1 = new THREE.Vector2();
  const lay = (wheelY, wheelZ) => {
    c1.set(wheelZ, wheelY);
    const dz = c0.x - c1.x, dy = c0.y - c1.y, D = Math.hypot(dz, dy), beta = Math.acos((r1 - r0) / D), run = Math.sqrt(D * D - (r1 - r0) ** 2);
    return { dir: Math.atan2(dy, dz), beta, run, total: 2 * run + r1 * (2 * Math.PI - 2 * beta) + r0 * 2 * beta };
  };
  const count = Math.round(lay(axle[1], axle[2]).total / 0.0135 / 2) * 2;
  const pitch = lay(axle[1], axle[2]).total / count;
  const mesh = new THREE.InstancedMesh(linkGeometry(pitch, head.chain.look), material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const p = new THREE.Vector2(), q = new THREE.Vector2(), m = new THREE.Matrix4();
  /** The point `s` metres along the loop: top run forwards, round the front, back underneath, round the rear. */
  const at = (path, s, out) => {
    const { dir, beta, run, total } = path;
    s = ((s % total) + total) % total;
    const on = (c, r, a) => out.set(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r);
    if (s < run) { on(c1, r1, dir + beta); out.x += Math.cos(dir + beta - Math.PI / 2) * s; out.y += Math.sin(dir + beta - Math.PI / 2) * s; return out; }
    s -= run;
    if (s < r0 * 2 * beta) return on(c0, r0, dir + beta - s / r0);
    s -= r0 * 2 * beta;
    if (s < run) { on(c0, r0, dir - beta); out.x += Math.cos(dir - beta - Math.PI / 2) * s; out.y += Math.sin(dir - beta - Math.PI / 2) * s; return out; }
    return on(c1, r1, dir - beta - (s - run) / r1);
  };
  const settle = (spin, wheelY, wheelZ) => {
    const path = lay(wheelY, wheelZ), step = path.total / count;
    const travel = (spin * r1) % (step * 2);
    at(path, travel, p);
    for (let i = 0; i < count; i++) {
      at(path, travel + (i + 1) * step, q);
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1, z = (q.x - p.x) / l, y = (q.y - p.y) / l, w = i % 2 ? 1.38 : 1;
      m.set(w, 0, 0, x, 0, z, y, p.y, 0, -y, z, p.x, 0, 0, 0, 1); // link runs along local +Z
      mesh.setMatrixAt(i, m);
      p.copy(q);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { set visible(on) { mesh.visible = on; }, lay: settle };
}

// ---------- bikes ----------
/** Soft darkness where the tyres meet the ground; the sun's shadow map is too coarse for that. */
let contact = null;
function makeContact(base) {
  contact ??= (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, 'rgba(0,0,0,.75)');
    fade.addColorStop(0.35, 'rgba(0,0,0,.45)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const material = new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const flat = (w, l, z) => new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0, z);
  const mesh = new THREE.Mesh(mergeGeometries([flat(0.42, 0.62, base / 2), flat(0.42, 0.62, -base / 2), flat(0.8, base * 1.5, 0)]), material);
  mesh.renderOrder = 1;
  return mesh;
}

export function makeVehicle(spec, { riderColor = 0xd9480f, detailed = true } = {}) {
  const { head, parts } = BIKES[spec.model][detailed ? 0 : 1];
  const matrices = Array.from({ length: RIDER_PARTS + 16 }, () => new THREE.Matrix4());
  const { material, dirt } = createSkin(), moved = createSkin(matrices, dirt).material;
  const list = [], bones = []; // the bike's shapes, and what moves each of them
  const add = (geometry, o) => { list.push({ geometry, part: RIDER_PARTS + bones.length }); bones.push(o); };
  const root = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
  root.add(lean);
  lean.add(body);
  const pivot = (name) => V(...head.parts[name].pivot);
  /** A part hung on `parent`, turning about its own pivot. */
  const hang = (name, parent, parentPivot) => {
    const group = new THREE.Group();
    add(parts[name], group);
    group.position.copy(pivot(name)).sub(parentPivot);
    parent.add(group);
    return group;
  };
  const lowAt = pivot('low').sub(pivot('steer'));
  const zero = V(), axis = V(...head.axis).normalize(), steerAt = pivot('steer'), armAt = pivot('arm');
  hang('body', body, zero);
  const cog = hang('cog', body, zero);
  const steer = hang('steer', body, zero);
  const low = hang('low', steer, steerAt);
  const frontWheel = hang('wheel_front', low, pivot('low'));
  const arm = hang('arm', body, zero);
  const rearWheel = hang('wheel_rear', arm, armAt);
  const levers = ['left', 'right'].map((s) => ({ group: hang(`lever_${s}`, steer, steerAt), axis: V(...head.levers[s]).normalize() }));
  // the fork tubes carry on up inside the outer legs, so they never run out when the wheel drops
  {
    const [x, r, top] = head.fork, s = sculpt(), look = linear(0x26262a, 0.22, 0.9, 0);
    for (const e of [-1, 1]) s.add(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.3, 14), look, e * x, 0, 0);
    const tubes = new THREE.Object3D();
    add(mergeVertices(s.done(), 1e-5), tubes);
    tubes.quaternion.setFromUnitVectors(UP, axis);
    tubes.position.copy(V(...top).setX(0)).sub(pivot('low')).addScaledVector(axis, 0.1);
    low.add(tubes);
  }
  // the shock turns and squashes between the frame and the swingarm
  const shockTop = pivot('shock'), shockEnd = V(...head.shock), shockDir = shockEnd.clone().sub(shockTop), shockLength = shockDir.length();
  const shock = new THREE.Group(), shockMesh = new THREE.Object3D();
  add(parts.shock, shockMesh);
  shockMesh.quaternion.setFromUnitVectors(UP, shockDir.clone().normalize()).invert();
  shock.position.copy(shockTop);
  shock.add(shockMesh);
  body.add(shock);

  // hoses and wiring bend between the bars and the frame
  let flex = null;
  if (parts.flex) {
    const geometry = parts.flex.clone(), rest = parts.flex.attributes.position, now = geometry.attributes.position, p = V();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(pivot('flex'));
    mesh.frustumCulled = false;
    body.add(mesh);
    let last = 0;
    flex = (angle) => {
      if (Math.abs(angle - last) < 0.004) return;
      last = angle;
      for (let i = 0; i < rest.count; i++) {
        p.fromBufferAttribute(rest, i);
        const t = clamp(p.dot(axis) / head.upper, 0, 1);
        p.applyAxisAngle(axis, angle * t * t * (3 - 2 * t));
        now.setXYZ(i, p.x, p.y, p.z);
      }
      now.needsUpdate = true;
    };
  }

  const chain = makeChain(head, body, material);
  const shade = makeContact(spec.base);
  root.add(shade);
  const person = makeRider(body, head, riderColor);
  person.bones.forEach((o, i) => { bones[i - RIDER_PARTS] = o; }); // the rider's entries come before the bike's

  // Bike and rider are one shape each, in near and far detail, plus a rough one that only the sun sees.
  const shapes = assemble(list, detailed ? [1, 0.36, 0.05] : [1, 0.26, 0.12]);
  const ball = new THREE.Sphere(V(), 1.9);
  const skin = (geometry, layer, far) => {
    const mesh = new THREE.Mesh(geometry, moved);
    mesh.boundingSphere = ball;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false; // the table already holds places in the world
    mesh.layers.set(layer);
    mesh.castShadow = layer === SHADOW_LAYER;
    mesh.receiveShadow = !mesh.castShadow;
    if (far) mesh.frustumCulled = false; // a thrown rider may be lying far from the bike
    root.add(mesh);
    return mesh;
  };
  const drawn = [skin(shapes[0], 0, false), skin(person.shapes[0], 0, true)], casters = [skin(shapes[2], SHADOW_LAYER, false), skin(person.shapes[2], SHADOW_LAYER, true)];
  const axleAt = pivot('wheel_rear').sub(armAt), armLength = Math.hypot(axleAt.y, axleAt.z), armRest = Math.asin(axleAt.y / armLength);
  const grip = V(...head.grip).sub(steerAt), d = V(), hand = V(), from = V();
  let pull = 0, muck = 0, inView = true;

  return {
    root, lean, body, rider: person.rider, wheels: [frontWheel, rearWheel], levers: levers.map((l) => l.group),
    /** `close` picks the detailed shapes, `shadow` whether it is worth a shadow, `seen` hides it when it is in the way. */
    detail(close, shadow, seen = true) {
      inView = seen;
      drawn[0].geometry = shapes[close ? 0 : 1];
      drawn[1].geometry = person.shapes[close ? 0 : 1];
      drawn[0].visible = shade.material.visible = seen;
      casters[0].visible = shadow;
    },
    /** Hands every part's place to the graphics card. */
    pose() {
      root.updateMatrixWorld(true);
      if (person.rider.parent !== body) person.rider.updateMatrixWorld(true);
      for (let i = -RIDER_PARTS; i < bones.length; i++) matrices[i + RIDER_PARTS].copy(bones[i].matrixWorld);
      root.getWorldPosition(ball.center);
      drawn[1].visible = person.rider.visible && inView;
      casters[1].visible = person.rider.visible && casters[0].visible;
    },
    dirty(amount) {
      muck = amount === 0 ? 0 : Math.min(0.62, muck + amount);
      dirt.value = muck && 0.28 + muck;
    },
    /** Moves every working part. `near` is false for bikes too far away for chain and hoses to matter. */
    animate(v, near, dt) {
      const [f, r] = v.wheels, drop = v.spec.rest * 0.5;
      const angle = -v.steer;
      shade.visible = f.contact || r.contact;
      shade.position.y = (f.comp + r.comp) / 2 - drop - v.spec.wheelR + 0.02;
      shade.rotation.x = -Math.atan2(f.comp - r.comp, v.spec.base);
      steer.quaternion.setFromAxisAngle(axis, angle);
      low.position.copy(lowAt).addScaledVector(axis, (f.comp - drop) / axis.y);
      frontWheel.rotation.x = f.spin;
      const lift = Math.asin(clamp((axleAt.y + r.comp - drop) / armLength, -0.95, 0.95)) - armRest;
      arm.rotation.x = lift;
      rearWheel.rotation.x = r.spin - lift;
      cog.rotation.x = (r.spin * head.chain.rear) / head.chain.front;
      pull += ((v.brake || 0) - pull) * toward(16, dt);
      for (const l of levers) l.group.quaternion.setFromAxisAngle(l.axis, pull * 0.24);

      d.copy(shockEnd).sub(armAt).applyAxisAngle(X, lift).add(armAt).sub(shockTop);
      shock.scale.y = d.length() / shockLength;
      shock.quaternion.setFromUnitVectors(UP, d.normalize());
      chain.visible = near;
      if (near) {
        chain.lay(r.spin, armAt.y + Math.sin(armRest + lift) * armLength, armAt.z - Math.cos(armRest + lift) * armLength);
        flex?.(angle);
      }
      if (person.rider.parent === body && person.rider.visible) this.ride(v, dt);
    },
    /**
     * The rider: a second weight on top of the bike, not a part of it. They stand up for speed and jumps, take landings
     * in the legs, sit and hang a boot out in corners, and stay more upright than the bike they are leaning over.
     */
    ride(v, dt) {
      const { pose, torso, skull, limbs, hips } = person, step = Math.min(dt, 1 / 30);
      const air = v.airTime > 0.1 || !!v.air, wheelie = v.wheelie > 0, pace = Math.abs(v.speed), fast = clamp(pace / v.spec.top, 0, 1);
      // how hard the bike is pushing up (or falling away) under their feet
      const push = dt > 0 ? clamp((v.vel.y - pose.climb) / dt, -90, 90) : 0;
      pose.climb = v.vel.y;
      pose.push += (push - pose.push) * toward(30, dt);
      pose.bobSpeed += (-pose.push * 0.75 - pose.bob * 170 - pose.bobSpeed * 14) * step;
      pose.bob = clamp(pose.bob + pose.bobSpeed * step, -0.17, 0.1);
      const cornering = clamp((Math.abs(v.lean) - 0.3) * 4, 0, 1);
      const stand = wheelie ? 0.1 : air ? 1 : clamp((pace - 5) / 5, 0, 1) * (1 - cornering) * 0.85;
      pose.stand += (stand - pose.stand) * toward(air ? 9 : 4.5, dt);
      const back = wheelie ? -0.15 : air ? -0.08 : -0.1 * (v.brake || 0) + 0.03 * fast;
      pose.back += (back - pose.back) * toward(6, dt);
      pose.whip += (v.whip - pose.whip) * toward(8, dt);
      pose.lag += (v.lean - pose.lag) * toward(5.5, dt); // the bike drops in first, the body follows
      pose.look += (clamp((v.turnRate || 0) * 0.55, -0.65, 0.65) - pose.look) * toward(7, dt);

      const legs = LEG[0] + LEG[1] - 0.015, foot = limbs[0].ankle, z = hips.z - pose.stand * 0.1 + pose.back;
      const tallest = foot.y + Math.sqrt(Math.max(0.01, legs * legs - (z - foot.z) ** 2 - 0.02));
      torso.position.set(-v.lean * 0.13 + pose.whip * 0.06, clamp(hips.y + pose.stand * 0.2 + pose.bob, hips.y - 0.03, tallest), z);
      // bend at the waist until the arms are comfortably bent
      const span = lerp(0.5, 0.41, fast * 0.7 + pose.stand * 0.3), gy = grip.y + steerAt.y - torso.position.y, gz = grip.z + steerAt.z - torso.position.z;
      const far = Math.hypot(gy, gz), along = (SHOULDER * SHOULDER - (span * span - 0.021) + far * far) / (2 * far), up = Math.sqrt(Math.max(0, SHOULDER * SHOULDER - along * along));
      const tilt = Math.atan2((along * gz - up * gy) / far, (along * gy + up * gz) / far);
      const lean = v.lean * 0.42 + (v.lean - pose.lag) * 0.45;
      torso.rotation.set(clamp(tilt, 0.1, 1.25), -v.steer * 0.3 - pose.look * 0.25, lean + pose.whip * 0.4);
      skull.rotation.set(0.12 - clamp(tilt, 0.1, 1.25) * 0.9, -pose.look * 0.8, v.lean * 0.62 - lean + pose.whip * 0.1);
      torso.updateMatrix();
      pose.leg += ((air || wheelie || pace < 3 ? 0 : cornering) * Math.sign(v.lean) - pose.leg) * toward(7, dt); // inside boot comes off the peg
      for (const l of limbs) {
        hand.copy(grip);
        hand.x *= l.x;
        hand.applyQuaternion(steer.quaternion).add(steerAt);
        hand.y += 0.012;
        from.copy(l.shoulder).applyMatrix4(torso.matrix);
        pole.set(l.x, 0.45, -0.45);
        reach(l.arm, ARM, from, hand);
        from.copy(l.hip).applyMatrix4(torso.matrix);
        pole.set(l.x * (0.32 + pose.stand * 0.25), 0.25, 1);
        const dab = clamp(pose.leg * l.x, 0, 1);
        boot.copy(l.ankle);
        boot.x += l.x * 0.17 * dab;
        boot.y += 0.06 * dab;
        boot.z += 0.42 * dab;
        l.boot.position.copy(boot);
        l.boot.rotation.x = -0.25 * dab;
        reach(l.leg, LEG, from, boot);
      }
    },
  };
}
const X = V(1, 0, 0);

/** Copy physics state onto the meshes. */
export function syncModel(model, v, near = true, dt = 1 / 60) {
  model.root.position.copy(v.pos);
  model.root.quaternion.copy(v.quat);
  // bank about the contact patch and add the whip
  const lean = model.lean, drop = v.spec.wheelR;
  lean.rotation.set(0, -v.whip * 0.85, -v.lean - v.whip * 0.55);
  lean.position.set(Math.sin(v.lean) * drop, (Math.cos(v.lean) - 1) * drop, 0);
  model.animate(v, near, dt);
  model.pose();
}
