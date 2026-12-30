// Puts the bikes and riders together and copies the physics onto their moving parts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BIKES, createSkin, paintGeometry } from './bikes.js';
import { clamp, lerp } from './noise.js';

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
    box: (look, w, h, d, r, ...at) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), look, ...at),
    /** A limb along +Y: [height, half width, half depth] rings, rounded at both ends. */
    limb(look, rings, ...at) {
      const g = new THREE.LatheGeometry(rings.map(([y, r]) => new THREE.Vector2(r, y)), 18);
      const p = g.attributes.position;
      const depth = (y) => { for (let i = 1; i < rings.length; i++) if (y <= rings[i][0] + 1e-6) { const [a, b] = [rings[i - 1], rings[i]]; const t = (y - a[0]) / (b[0] - a[0] || 1); return lerp((a[2] ?? a[1]) / (a[1] || 1), (b[2] ?? b[1]) / (b[1] || 1), clamp(t, 0, 1)); } return 1; };
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * depth(p.getY(i)));
      g.computeVertexNormals();
      add(g, look, ...at);
    },
    done: () => mergeGeometries(list),
  };
}

const ARM = [0.29, 0.29], LEG = [0.43, 0.43];
function makeRider(body, head, material, color) {
  const kit = linear(color, 0.8, 0, 0), trousers = linear(0x2a2b31, 0.85, 0, 0), dark = linear(0x15161a, 0.82, 0, 0), pale = linear(0xe9e4d8, 0.75, 0, 0);
  const shell = linear(color, 0.22, 0.1, 0), lens = linear(0x0b1018, 0.12, 0.9, 0), boot = linear(0x1c1c20, 0.55, 0.1, 0);
  const rider = new THREE.Group();
  const piece = (geometry, parent = rider) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // upper body, from the hips; the head keeps looking down the track
  let s = sculpt();
  s.limb(dark, [[-0.1, 0.02], [-0.08, 0.12, 0.1], [0, 0.165, 0.125], [0.09, 0.15, 0.115], [0.12, 0.13, 0.1]]);
  s.limb(kit, [[0.05, 0.145, 0.112], [0.16, 0.15, 0.115], [0.28, 0.178, 0.125], [0.39, 0.192, 0.12], [0.45, 0.17, 0.1], [0.5, 0.085, 0.075], [0.53, 0.06, 0.06]]);
  s.box(dark, 0.27, 0.25, 0.07, 0.03, 0, 0.32, 0.095);          // chest armour
  s.box(pale, 0.13, 0.05, 0.02, 0.008, 0, 0.35, 0.128);
  s.box(pale, 0.23, 0.17, 0.02, 0.008, 0, 0.31, -0.118, 0.05);  // panel on the back
  s.box(dark, 0.25, 0.055, 0.23, 0.025, 0, 0.5, 0.0, 0.15);     // neck brace
  for (const x of [-1, 1]) s.add(new THREE.SphereGeometry(0.066, 14, 10), kit, x * 0.185, 0.425, 0);
  const torso = piece(s.done());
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
  const skullMesh = piece(s.done(), torso);
  skullMesh.position.set(0, 0.63, 0.035);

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
  const [px, py, pz] = head.peg;
  const makeBoot = (x) => {
    s = sculpt();
    s.box(boot, 0.09, 0.085, 0.26, 0.035, x * px, py + 0.055, pz + 0.045, 0.06);
    s.box(dark, 0.094, 0.022, 0.275, 0.008, x * px, py + 0.02, pz + 0.045, 0.06);
    return piece(s.done());
  };

  const limbs = [-1, 1].map((x) => ({
    x, boot: makeBoot(x), arm: [piece(upperArm), piece(forearm)], leg: [piece(thigh), piece(shin)],
    ankle: V(x * px, py + 0.1, pz - 0.02), shoulder: V(x * 0.185, 0.425, 0), hip: V(x * 0.09, -0.01, 0.02),
  }));
  body.add(rider);
  const seat = head.seat[2];
  return { rider, torso, skull: skullMesh, limbs, hips: V(0, seat[1] + 0.1, seat[2] - 0.02), pose: { y: 0, z: 0, tilt: 0.36, leg: 0 } };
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
  for (const x of [-0.0048, 0.0036]) s.add(new THREE.ExtrudeGeometry(shape, { depth: 0.0013, bevelEnabled: false, curveSegments: 4 }), plates, x, 0, 0, 0, -Math.PI / 2);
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
  mesh.castShadow = true;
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
  return (spin, wheelY, wheelZ) => {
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
  const { material, dirt } = createSkin();
  const root = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
  root.add(lean);
  lean.add(body);
  const pivot = (name) => V(...head.parts[name].pivot);
  /** A part hung on `parent`, turning about its own pivot. */
  const hang = (name, parent, parentPivot) => {
    const group = new THREE.Group(), mesh = new THREE.Mesh(parts[name], material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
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
    const tubes = new THREE.Mesh(s.done(), material);
    tubes.quaternion.setFromUnitVectors(UP, axis);
    tubes.position.copy(V(...top).setX(0)).sub(pivot('low')).addScaledVector(axis, 0.1);
    low.add(tubes);
  }
  // the shock turns and squashes between the frame and the swingarm
  const shockTop = pivot('shock'), shockEnd = V(...head.shock), shockDir = shockEnd.clone().sub(shockTop), shockLength = shockDir.length();
  const shock = new THREE.Group(), shockMesh = new THREE.Mesh(parts.shock, material);
  shockMesh.castShadow = true;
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
  const person = makeRider(body, head, material, riderColor);
  const axleAt = pivot('wheel_rear').sub(armAt), armLength = Math.hypot(axleAt.y, axleAt.z), armRest = Math.asin(axleAt.y / armLength);
  const grip = V(...head.grip).sub(steerAt), d = V(), hand = V(), from = V();
  let pull = 0, muck = 0;

  return {
    root, lean, body, rider: person.rider, wheels: [frontWheel, rearWheel], levers: levers.map((l) => l.group),
    dirty(amount) {
      muck = amount === 0 ? 0 : Math.min(0.62, muck + amount);
      dirt.value = muck && 0.28 + muck;
    },
    /** Moves every working part. `near` is false for bikes too far away for chain and hoses to matter. */
    animate(v, near) {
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
      pull += ((v.brake || 0) - pull) * 0.25;
      for (const l of levers) l.group.quaternion.setFromAxisAngle(l.axis, pull * 0.24);

      d.copy(shockEnd).sub(armAt).applyAxisAngle(X, lift).add(armAt).sub(shockTop);
      shock.scale.y = d.length() / shockLength;
      shock.quaternion.setFromUnitVectors(UP, d.normalize());
      if (near) {
        chain(r.spin, armAt.y + Math.sin(armRest + lift) * armLength, armAt.z - Math.cos(armRest + lift) * armLength);
        flex?.(angle);
      }
      if (person.rider.parent === body && person.rider.visible) this.ride(v, f, r);
    },
    /** The rider's hands stay on the grips and boots on the pegs while the body moves about. */
    ride(v) {
      const { pose, torso, skull, limbs, hips } = person;
      const air = v.airTime > 0.15 || v.air, wheelie = v.wheelie > 0;
      const soft = 0.09, fast = clamp(Math.abs(v.speed) / v.spec.top, 0, 1);
      pose.y += ((air ? 0.13 : wheelie ? 0.02 : 0.03 * fast) - pose.y) * soft;
      pose.z += ((wheelie ? -0.13 : air ? -0.07 : -0.05 * (v.brake || 0)) - pose.z) * soft;
      pose.tilt += ((wheelie ? 0.3 : air ? 0.62 : 0.34 + fast * 0.22) - pose.tilt) * soft;
      torso.position.copy(hips);
      torso.position.y += pose.y;
      torso.position.z += pose.z;
      torso.position.x = -v.lean * 0.08 + v.whip * 0.05;
      torso.rotation.set(pose.tilt, angle0(v) * 0.35, v.lean * 0.18 + v.whip * 0.3);
      skull.rotation.set(0.1 - pose.tilt, angle0(v) * 0.5, -v.lean * 0.1);
      torso.updateMatrix();
      const out = clamp((Math.abs(v.lean) - 0.42) * 4, 0, 1) * (air || wheelie ? 0 : 1);
      pose.leg += (out * Math.sign(v.lean) - pose.leg) * soft * 1.4; // inside boot comes off the peg in a hard corner
      for (const l of limbs) {
        hand.copy(grip);
        hand.x *= l.x;
        hand.applyQuaternion(steer.quaternion).add(steerAt);
        hand.y += 0.012;
        from.copy(l.shoulder).applyMatrix4(torso.matrix);
        pole.set(l.x * 1, 0.35, -0.45);
        reach(l.arm, ARM, from, hand);
        from.copy(l.hip).applyMatrix4(torso.matrix);
        pole.set(l.x * 0.32, 0.25, 1);
        const dab = clamp(pose.leg * l.x, 0, 1);
        boot.copy(l.ankle);
        boot.x += l.x * 0.17 * dab;
        boot.y += 0.06 * dab;
        boot.z += 0.42 * dab;
        l.boot.position.subVectors(boot, l.ankle);
        l.boot.rotation.x = -0.25 * dab;
        reach(l.leg, LEG, from, boot);
      }
    },
  };
}
const X = V(1, 0, 0), angle0 = (v) => -v.steer;

/** Copy physics state onto the meshes. */
export function syncModel(model, v, near = true) {
  model.root.position.copy(v.pos);
  model.root.quaternion.copy(v.quat);
  // bank about the contact patch and add the whip
  const lean = model.lean, drop = v.spec.wheelR;
  lean.rotation.set(0, -v.whip * 0.85, -v.lean - v.whip * 0.55);
  lean.position.set(Math.sin(v.lean) * drop, (Math.cos(v.lean) - 1) * drop, 0);
  model.animate(v, near);
}
