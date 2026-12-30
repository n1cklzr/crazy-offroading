import * as THREE from 'three';
import { createWorld, TRACK_WIDTH } from './world.js';
import { VEHICLES } from './specs.js';
import { Vehicle } from './vehicle.js';
import { makeVehicle, syncModel } from './models.js';
import { buildSky, buildTerrain, buildProps, SUN_DIR } from './scenery.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createRivals } from './rivals.js';
import { createRenderer, createPost, describeGPU } from './renderer.js';
import { createSettings } from './settings.js';
import { clamp, lerp } from './noise.js';
import './style.css';

const LAPS = 2;
const STEP = 1 / 120;
const $ = (id) => document.getElementById(id);

const touch = matchMedia('(pointer: coarse)').matches;
let settings = createSettings(touch ? 'medium' : 'high');
const renderer = await createRenderer($('view'), settings.values.renderer === 'webgl');
const gpu = await describeGPU(renderer);
// software rendering cannot run the high preset; only matters before the player has chosen
if (gpu.software) settings = createSettings('low');
const opt = settings.values;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.2, 1500);
const world = createWorld();
const { sky, sun } = buildSky(scene);
const terrain = buildTerrain(scene, world);
const props = buildProps(scene, world);
const effects = createEffects(scene, $('lens'));
const audio = createAudio();

// soft environment so paint, water and wet mud have something to reflect
{
  const envScene = new THREE.Scene();
  envScene.add(sky.clone());
  envScene.children[0].scale.setScalar(100);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04, 1, 2000).texture;
  scene.environmentIntensity = 0.55;
}

const post = createPost(renderer, scene, camera);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * opt.scale);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  $('lens').width = w;
  $('lens').height = h;
}
addEventListener('resize', resize);

function applySettings(key) {
  if (key === 'renderer') { location.reload(); return; }
  sun.castShadow = opt.shadows > 0;
  if (opt.shadows) sun.shadow.mapSize.set(opt.shadows, opt.shadows);
  terrain.setRutResolution(opt.rutRes);
  props.setQuality(opt);
  camera.far = Math.max(600, opt.distance * 1.6);
  sky.scale.setScalar(camera.far * 0.9);
  scene.fog.density = 2.6 / opt.distance;
  if (!key || ['preset', 'aa', 'blur', 'bloom'].includes(key)) post.build(opt);
  audio.setVolume(opt.volume);
  $('fps').hidden = !opt.fps;
  if (!opt.splatter) effects.wipe();
  resize();
}

// ---------- game state ----------
const state = {
  mode: 'menu', key: 'smoker', time: 0, countdown: 0, score: 0, total: 0, s: 0, camMode: 0,
  crashTimer: 0, offTimer: 0, place: 1, lastBeep: 4, bestLap: 0, lapStart: 0, lap: 1, shake: 0,
};
let player, model, rivals = [], ragdoll = null;

function choose(key) {
  const spec = VEHICLES[key];
  state.key = key;
  restoreRider();
  if (model) scene.remove(model.root);
  for (const r of rivals) scene.remove(r.model.root);
  model = makeVehicle(spec);
  scene.add(model.root);
  player = new Vehicle(spec, world);
  rivals = createRivals(scene, world, spec);
  gridUp();
  showRivals(state.mode !== 'menu');
  audio.setEngine(spec.sound);
  for (const b of document.querySelectorAll('.ride')) b.setAttribute('aria-pressed', b.dataset.key === key);
  $('stats').innerHTML = Object.entries(spec.stats)
    .map(([n, v]) => `<div class="stat"><span>${n}</span><i style="--v:${v * 10}%"></i></div>`).join('');
}

const showRivals = (on) => rivals.forEach((r) => (r.model.root.visible = on));

function gridUp() {
  restoreRider();
  player.reset(world.wrap(-13), 0);
  state.s = world.wrap(-13);
  state.total = -13;
  for (const r of rivals) r.reset();
  // settle onto the suspension before anyone sees it
  for (let i = 0; i < 240; i++) player.step(STEP, { throttle: 0, brake: 1, steer: 0, lean: 0, parked: true });
    player.vel.set(0, player.vel.y, 0);
  player.events.length = 0;
  player.airTime = 0;
  model.dirty(0);
  syncModel(model, player);
}

function start() {
  audio.start();
  audio.setEngine(VEHICLES[state.key].sound);
  terrain.reset();
  effects.clear();
  gridUp();
  showRivals(true);
  Object.assign(state, { mode: 'countdown', countdown: 3.4, time: 0, score: 0, lap: 1, lapStart: 0, bestLap: 0, crashTimer: 0, offTimer: 0, place: 1, lastBeep: 4 });
  $('menu').hidden = $('results').hidden = $('pause').hidden = $('settings').hidden = true;
  $('hud').hidden = false;
  $('feed').replaceChildren();
  document.activeElement?.blur();
  snapCamera();
}

function showPanel(name) {
  for (const el of document.querySelectorAll('[data-panel]')) el.hidden = el.dataset.panel !== name;
  $('menu').dataset.open = name;
  document.querySelector(`[data-panel="${name}"] button, [data-panel="${name}"] select`)?.focus({ preventScroll: true });
}
// the settings screen is reachable from the menu and from the pause sheet
function openSettings() { $('settings').hidden = false; $(state.mode === 'menu' ? 'menu' : 'pause').hidden = true; }
function closeSettings() { $('settings').hidden = true; $(state.mode === 'menu' ? 'menu' : 'pause').hidden = false; }

function toMenu() {
  state.mode = 'menu';
  showPanel('home');
  showRivals(false);
  $('menu').hidden = false;
  $('hud').hidden = $('results').hidden = $('pause').hidden = true;
  audio.silence();
  effects.clear();
  terrain.reset();
  gridUp();
}

function callout(text, points, bad) {
  const el = document.createElement('div');
  el.className = 'pop' + (bad ? ' bad' : '');
  el.textContent = points ? `${text}  +${points}` : text;
  $('feed').prepend(el);
  while ($('feed').children.length > 4) $('feed').lastChild.remove();
  setTimeout(() => el.remove(), 2200);
}

// rider thrown from the bike
const tumble = new THREE.Vector3();
function throwRider() {
  if (!model.rider) return;
  scene.attach(model.rider);
  ragdoll = { vel: player.vel.clone().multiplyScalar(0.7).add(tumble.set((Math.random() - 0.5) * 4, 5, (Math.random() - 0.5) * 4)) };
}
function restoreRider() {
  if (!ragdoll || !model?.rider) return;
  model.body.add(model.rider);
  model.rider.position.set(0, 0.04, -0.02);
  model.rider.rotation.set(0, 0, 0);
  ragdoll = null;
}

function recover() {
  if (state.mode !== 'race') return;
  restoreRider();
  player.reset(state.s, 0);
  state.crashTimer = state.offTimer = 0;
  syncModel(model, player);
  snapCamera();
}

const input = createInput((action) => {
  if (action === 'reset') recover();
  else if (action === 'camera') state.camMode = (state.camMode + 1) % 3;
  else if (action === 'mute') audio.toggleMute();
  else if (action === 'menu') {
    if (state.mode === 'menu') showPanel('home');
    else if (!$('settings').hidden) closeSettings();
    else togglePause();
  }
});

function togglePause() {
  if (state.mode === 'race' || state.mode === 'countdown') {
    state.resume = state.mode;
    state.mode = 'paused';
    $('pause').hidden = false;
    audio.silence();
  } else if (state.mode === 'paused') {
    state.mode = state.resume;
    $('pause').hidden = true;
  }
}

// ---------- simulation ----------
const prevContact = [];
function paintRuts(v, slot) {
  v.wheels.forEach((w, i) => {
    const key = slot * 4 + i, prev = prevContact[key];
    if (w.contact) {
      if (prev && prev.distanceToSquared(w.ground) < 0.25) return;
      if (prev && prev.distanceToSquared(w.ground) < 16) terrain.paintRut(prev, w.ground, v.spec.wheelW * 1.1, 0.16 + w.mud * 0.3);
      (prevContact[key] ??= new THREE.Vector3()).copy(w.ground);
    } else prevContact[key] = undefined;
  });
}

function collide() {
  const radius = player.bike ? 0.9 : 2.4;
  for (const r of rivals) {
    const dx = player.pos.x - r.pos.x, dz = player.pos.z - r.pos.z, d = Math.hypot(dx, dz);
    if (d > radius * 2 || d < 0.01 || Math.abs(player.pos.y - r.pos.y) > 1.8) continue;
    const push = radius * 2 - d, nx = dx / d, nz = dz / d;
    player.pos.x += nx * push * 0.5;
    player.pos.z += nz * push * 0.5;
    player.vel.x += nx * push * 3;
    player.vel.z += nz * push * 3;
    r.lateral = clamp(r.lateral - (nx * -world.pointAt(r.s).tan.z + nz * world.pointAt(r.s).tan.x) * push, -TRACK_WIDTH / 2, TRACK_WIDTH / 2);
    r.speed *= 0.985;
  }
}

let controls = { throttle: 0, brake: 0, steer: 0, lean: 0, boost: false };
function simulate(dt) {
  const racing = state.mode === 'race';
  const locked = !racing || player.crashed;
  player.step(dt, locked ? { throttle: 0, brake: 1, steer: 0, lean: 0, parked: true } : controls);
  if (state.mode === 'countdown' || state.mode === 'menu') player.vel.set(0, player.vel.y, 0);
  if (!racing && state.mode !== 'finished') return;

  state.time += dt;
  for (const r of rivals) {
    r.step(dt, true, state.total);
    if (!r.finished && r.total >= world.length * LAPS) r.finished = state.time;
  }
  if (!racing) return;
  collide();

  const p = world.project(player.pos.x, player.pos.z, state.s);
  state.total += world.delta(p.s, state.s);
  state.s = p.s;

  const lap = Math.floor(state.total / world.length) + 1;
  if (lap > state.lap) {
    const t = state.time - state.lapStart;
    state.bestLap = state.bestLap ? Math.min(state.bestLap, t) : t;
    state.lapStart = state.time;
    state.lap = lap;
    if (lap <= LAPS) { callout(lap === LAPS ? 'FINAL LAP' : `LAP ${lap}`); audio.beep(660); }
  }
  state.place = 1 + rivals.filter((r) => (r.finished ? true : r.total > state.total)).length;
  if (state.total >= world.length * LAPS) finish();

  if (player.crashed) {
    state.crashTimer += dt;
    if (state.crashTimer > 2.2) recover();
  }
  // wandering too far off the course puts you back on it
  state.offTimer = p.offset > TRACK_WIDTH * 1.5 ? state.offTimer + dt : 0;
  if (state.offTimer > 2.5) recover();
}

function handleEvents() {
  for (const e of player.events) {
    if (e.crash) {
      callout('WIPEOUT', 0, true);
      throwRider();
      audio.thud(2);
      effects.burst(player.pos.x, world.heightAt(player.pos.x, player.pos.z), player.pos.z, 2.5, true);
      state.shake = 1;
    } else if (e.name === 'LAND') {
      if (e.impact > 0.4) {
        const gy = world.heightAt(player.pos.x, player.pos.z);
        effects.burst(player.pos.x, gy, player.pos.z, Math.min(2, e.impact), world.mudAt(player.pos.x, player.pos.z) > 0.2);
        audio.thud(e.impact);
        state.shake = Math.min(1, e.impact * 0.5);
      }
    } else if (state.mode === 'race') {
      state.score += e.points;
      callout(e.name, e.points);
    }
  }
  player.events.length = 0;
}

function finish() {
  state.mode = 'finished';
  const bonus = Math.max(0, 6 - state.place) * 1000;
  state.score += bonus;
  $('results-title').textContent = state.place === 1 ? 'YOU WIN' : `P${state.place} OF 6`;
  $('results-body').innerHTML = [
    ['Time', clock(state.time)], ['Best lap', clock(state.bestLap)], ['Style points', state.score.toLocaleString()],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('results').hidden = false;
  audio.beep(880, 0.6);
}

// ---------- camera ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3();
const heading = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3();
function updateCamera(dt, snap) {
  const spec = player.spec;
  if (state.mode === 'menu') {
    const a = performance.now() * 0.00012 + 0.7;
    const d = player.bike ? 4.4 : 10;
    want.set(player.pos.x + Math.sin(a) * d, player.pos.y + (player.bike ? 0.9 : 2.2), player.pos.z + Math.cos(a) * d);
    camPos.copy(want);
    camLook.copy(player.pos);
    camLook.y += player.bike ? 0.4 : 0.6;
  } else {
    dir.set(0, 0, 1).applyQuaternion(player.quat);
    if (player.vel.lengthSq() > 16 && player.speed > 0) dir.lerp(want.copy(player.vel).normalize(), 0.65);
    dir.y = 0;
    if (dir.lengthSq() > 0.01 && !player.crashed) heading.lerp(dir.normalize(), snap ? 1 : 1 - Math.exp(-dt * 4)).normalize();
    const cine = state.camMode === 2;
    const dist = (player.bike ? [4.6, 3, 9] : [10, 7.5, 17])[state.camMode];
    const height = (player.bike ? [1.7, 1.35, 1.1] : [3.8, 3, 1.8])[state.camMode];
    want.copy(player.pos).addScaledVector(heading, -dist);
    if (cine) want.addScaledVector(dir.set(-heading.z, 0, heading.x), dist * 0.75);
    want.y = Math.max(want.y + height, world.heightAt(want.x, want.z) + 0.8);
    camPos.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 9));
    want.copy(player.pos).addScaledVector(heading, player.bike ? 2 : 3);
    want.y += player.bike ? 0.8 : spec.wheelR + 0.4;
    camLook.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 14));
  }
  camera.position.copy(camPos);
  state.shake *= Math.exp(-dt * 5);
  const rough = opt.shake ? state.shake * 0.35 + (player.grounded ? Math.min(0.025, Math.abs(player.speed) * 0.0008) : 0) : 0;
  camera.position.x += (Math.random() - 0.5) * rough;
  camera.position.y += (Math.random() - 0.5) * rough;
  camera.lookAt(camLook);
  const fast = clamp(Math.abs(player.speed) / spec.top, 0, 1.3);
  const narrow = camera.aspect < 1 ? 14 : 0;
  camera.fov = lerp(camera.fov, (state.mode === 'menu' ? 46 : 60 + fast * 16) + narrow, snap ? 1 : 1 - Math.exp(-dt * 4));
  // keep the menu vehicle clear of the panel on wide screens
  if (state.mode === 'menu' && camera.aspect > 1.2) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.17, 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  effects.setFov(camera.fov);
  rush = state.mode === 'race' ? fast * fast + (controls.boost ? 0.4 : 0) : 0;
}
let rush = 0;
function snapCamera() {
  heading.set(0, 0, 1).applyQuaternion(player.quat).setY(0).normalize();
  updateCamera(0.016, true);
}

// ---------- HUD ----------
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const map = $('map').getContext('2d');
function drawMap() {
  const s = 160 / 340, at = (p) => [80 - p.x * s, 80 - p.z * s];
  map.clearRect(0, 0, 160, 160);
  map.lineJoin = 'round';
  map.strokeStyle = 'rgba(244,239,230,.55)';
  map.lineWidth = 5;
  map.beginPath();
  world.path.forEach((p, i) => (i ? map.lineTo(...at(p)) : map.moveTo(...at(p))));
  map.closePath();
  map.stroke();
  const dot = (p, color, r) => { map.fillStyle = color; map.beginPath(); map.arc(...at(p), r, 0, 7); map.fill(); };
  for (const r of rivals) dot(r.pos, '#1a1a1a', 3.5);
  dot(player.pos, '#ff6a13', 5);
}
let hudTimer = 0;
function updateHud(dt) {
  $('speed').textContent = Math.round(Math.abs(player.speed) * 3.6);
  $('boost').style.transform = `scaleX(${player.boost})`;
  const wheelie = player.wheelie > 0.4 ? `WHEELIE ${player.wheelie.toFixed(1)}s` : player.airTime > 0.6 && !player.crashed ? `AIR ${player.airTime.toFixed(1)}s` : '';
  $('live').textContent = wheelie;
  const count = $('count');
  if (state.mode === 'countdown') count.textContent = Math.ceil(Math.min(3, state.countdown));
  else count.textContent = state.mode === 'race' && state.time < 0.8 ? 'GO' : '';
  hudTimer += dt;
  if (hudTimer < 0.08) return;
  hudTimer = 0;
  $('pos').textContent = `${state.place}/6`;
  $('lap').textContent = `${Math.min(LAPS, Math.max(1, state.lap))}/${LAPS}`;
  $('time').textContent = clock(state.time);
  $('score').textContent = state.score.toLocaleString();
  drawMap();
}

// ---------- loop ----------
let last = performance.now(), accumulator = 0, frames = 0, frameTime = 0;
function frame(now) {
  const raw = Math.max(0, (now - last) / 1000);
  // slow machines drop frames rather than dropping into slow motion
  const dt = Math.min(0.1, raw);
  last = now;
  frames++; frameTime += raw;
  if (frameTime > 0.5) {
    if (opt.fps) $('fps').textContent = `${Math.round(frames / frameTime)} FPS · ${gpu.api}`;
    frames = frameTime = 0;
  }

  if (state.mode !== 'paused') {
    controls = input.read();
    if (state.mode === 'countdown') {
      state.countdown -= dt;
      const n = Math.ceil(state.countdown);
      if (n < state.lastBeep && n <= 3) { state.lastBeep = n; audio.beep(n > 0 ? 440 : 880, n > 0 ? 0.15 : 0.5); }
      if (state.countdown <= 0) state.mode = 'race';
    }
    accumulator += dt;
    while (accumulator >= STEP) { simulate(STEP); accumulator -= STEP; }

    handleEvents();
    syncModel(model, player);
    for (const r of rivals) {
      syncModel(r.model, r);
      if (state.mode === 'race' || state.mode === 'finished') {
        effects.fromVehicle(r, dt, false, 0.45 * opt.particles);
        if (r.pos.distanceToSquared(camPos) < 3600) paintRuts(r, 1 + rivals.indexOf(r));
        r.model.dirty(dt * r.wheels[0].mud * 0.05);
        if (r.landed) { effects.burst(r.pos.x, world.heightAt(r.pos.x, r.pos.z), r.pos.z, 0.6, false); r.landed = false; }
      }
    }
    if (state.mode === 'race') {
      effects.fromVehicle(player, dt, true, opt.particles);
      paintRuts(player, 0);
      if (player.grounded) model.dirty(dt * Math.abs(player.speed) * 0.0015 * (0.3 + world.mudAt(player.pos.x, player.pos.z) * 4));
    } else if (state.mode === 'countdown' && controls.throttle) effects.fromVehicle(player, dt, false, 0.6 * opt.particles);

    if (ragdoll) {
      const r = model.rider.position;
      ragdoll.vel.y -= 14 * dt;
      r.addScaledVector(ragdoll.vel, dt);
      const gy = world.heightAt(r.x, r.z) + 0.15;
      if (r.y < gy) { r.y = gy; ragdoll.vel.multiplyScalar(0.8); ragdoll.vel.y = Math.abs(ragdoll.vel.y) * 0.2; }
      const spin = Math.min(1, ragdoll.vel.length() / 8);
      model.rider.rotateX(dt * 9 * spin);
      model.rider.rotateZ(dt * 4 * spin);
    }

    effects.update(dt, world.heightAt);
    terrain.update(dt);
    if (state.mode === 'menu' || !opt.splatter) effects.wipe();
    audio.update(dt, player, controls.throttle, state.mode === 'race' || state.mode === 'countdown');
    updateCamera(dt);
    if (state.mode !== 'menu') updateHud(dt);
  }

  sun.position.copy(player.pos).addScaledVector(SUN_DIR, 90);
  sun.target.position.copy(player.pos);
  sky.position.copy(camera.position);
  props.cull(camera.position);
  post.render(now, rush);
}

// ---------- menu wiring ----------
for (const [key, spec] of Object.entries(VEHICLES)) {
  const b = document.createElement('button');
  b.className = 'ride';
  b.dataset.key = key;
  b.innerHTML = `<b>${spec.name}</b><small>${spec.tag}</small>`;
  b.addEventListener('click', () => { audio.start(); choose(key); refreshRide(); });
  $('rides').append(b);
}
$('go').addEventListener('click', start);
$('again').addEventListener('click', start);
$('garage').addEventListener('click', toMenu);
$('quit').addEventListener('click', toMenu);
$('resume').addEventListener('click', togglePause);
$('restart').addEventListener('click', start);
for (const b of document.querySelectorAll('[data-go]')) {
  b.addEventListener('click', () => (b.dataset.go === 'settings' ? openSettings() : showPanel(b.dataset.go)));
}
$('pause-settings').addEventListener('click', openSettings);
$('settings-back').addEventListener('click', closeSettings);
const refreshRide = () => ($('current-ride').textContent = VEHICLES[state.key].name);
settings.mount($('options'), applySettings);
$('gpu').textContent = `${gpu.api}${gpu.name ? ' · ' + gpu.name : ''}`;
$('gpu-warning').hidden = !gpu.software;
$('pause-button').addEventListener('click', togglePause);
if (touch) document.body.classList.add('touch');
applySettings();

// a new published version reloads the page: remember which ride was picked
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ key: state.key }));
function boot(data) {
  choose(VEHICLES[data?.key] ? data.key : 'smoker');
  refreshRide();
  showPanel('home');
  snapCamera();
  renderer.setAnimationLoop(frame);
  $('loading').remove();
}
if (hot?.ready) hot.ready(boot);
else boot(hot?.data);
window.__game = { state, world, renderer, start, choose, recover, snapCamera, get player() { return player; } };
