import * as THREE from 'three';
import { createWorld, TRACK_WIDTH } from './world.js';
import { VEHICLES } from './specs.js';
import { Vehicle, guideTo } from './vehicle.js';
import { makeVehicle, syncModel } from './models.js';
import { buildSky, buildTerrain, buildProps, buildWater } from './scenery.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createRivals } from './rivals.js';
import { createRenderer, createPost, describeGPU } from './renderer.js';
import { createSettings } from './settings.js';
import { loadBikes } from './bikes.js';
import { layDirt } from './dirt.js';
import { clamp, lerp } from './noise.js';
import '@fontsource/anton/latin-400.css';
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
const camera = new THREE.PerspectiveCamera(62, 1, 0.15, 1500);
const world = createWorld();
const { sky, sun, follow, setHaze } = buildSky(scene, renderer);
const terrain = buildTerrain(scene, world, renderer);
const props = buildProps(scene, world);
const water = buildWater(scene, world);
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

const post = createPost(renderer, scene, camera, sun);

const stage = $('stage');
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  // sharp screens have far more pixels than the picture needs: past this many they only cost speed
  const plenty = Math.sqrt(((touch ? 1.2e6 : 2.3e6) * Math.max(1, opt.scale ** 2)) / Math.max(1, w * h));
  renderer.setPixelRatio(Math.min(Math.min(devicePixelRatio, 2) * opt.scale, plenty) * ease.scale);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  $('lens').width = w;
  $('lens').height = h;
}
new ResizeObserver(resize).observe(stage);

/**
 * Steps the picture down when the graphics card cannot keep up, and undoes it if a frame limit was the real reason.
 * It starts judging in the menu and remembers the answer, so a race begins at a speed the machine can hold; each visit
 * tries one step better than the last.
 */
const EASE = [{ scale: 0.85 }, { rays: false }, { scale: 0.7 }, { ao: false }, { water: false }, { bloom: false, blur: false }, { scale: 0.55 }];
const EASE_STORE = 'offroad-beasts.ease';
let easeLevel = 0, recent = [], lastFps = 0, noGain = 0;
try { if (opt.autoRes) easeLevel = clamp((Number(localStorage.getItem(EASE_STORE)) || 0) - 1, 0, EASE.length); } catch { /* storage unavailable */ }
let ease = Object.assign({ scale: 1 }, ...EASE.slice(0, easeLevel));
const keepEase = () => { try { localStorage.setItem(EASE_STORE, easeLevel); } catch { /* ignore */ } };
let warmUp = 1.5; // seconds after loading that say nothing about the speed
function watchSpeed(raw) {
  if (warmUp > 0) { warmUp -= raw; return; }
  if (!opt.autoRes || state.mode === 'paused' || state.mode === 'finished' || raw > 2 || noGain > 1 || easeLevel >= EASE.length) return;
  recent.push(raw);
  if (recent.reduce((a, b) => a + b, 0) < 1.1 || recent.length < 5) return;
  const fps = 1 / recent.sort((a, b) => a - b)[recent.length >> 1]; // the usual frame, so one hitch does not count
  recent = [];
  if (lastFps) noGain = fps > 27 && fps < lastFps * 1.05 ? noGain + 1 : 0;
  if (noGain > 1) { ease = { scale: 1 }; easeLevel = 0; keepEase(); applySettings(); return; } // something else sets the pace, such as a 30 fps limit
  lastFps = 0;
  if (fps > 51) return;
  lastFps = fps;
  const step = EASE[easeLevel++];
  ease = { ...ease, ...step };
  keepEase();
  if ('scale' in step) resize(); else applySettings();
}

function applySettings(key) {
  if (key === 'renderer') { location.reload(); return; }
  sun.castShadow = opt.shadows > 0;
  if (opt.shadows) sun.shadow.mapSize.set(opt.shadows, opt.shadows);
  props.setQuality(opt);
  camera.far = Math.max(600, opt.distance * 1.6);
  sky.scale.setScalar(camera.far * 0.9);
  setHaze(2.6 / opt.distance);
  if (key && key in opt && !['volume', 'fps', 'guide', 'splatter', 'shake'].includes(key)) { ease = { scale: 1 }; easeLevel = noGain = lastFps = 0; recent = []; keepEase(); }
  const now = { ...opt, ...ease };
  water.setReflections(now.water);
  if (!key || ['preset', 'aa', 'blur', 'bloom', 'ao', 'rays', 'shadows', 'autoRes'].includes(key)) post.build(now);
  audio.setVolume(opt.volume);
  $('fps').hidden = !opt.fps;
  if (!opt.splatter) effects.wipe();
  resize();
}

// ---------- game state ----------
const state = {
  mode: 'menu', key: 'light', time: 0, countdown: 0, score: 0, total: 0, s: 0, camMode: 0,
  crashTimer: 0, offTimer: 0, place: 1, lastBeep: 4, bestLap: 0, lapStart: 0, lap: 1, shake: 0, side: 0,
};
let player, model, rivals = [], ragdoll = null;
const models = {}; // built the first time each bike is picked

function choose(key) {
  const spec = VEHICLES[key];
  restoreRider();
  if (model) scene.remove(model.root);
  state.key = key;
  model = models[key] ??= makeVehicle(spec);
  scene.add(model.root);
  player = new Vehicle(spec, world);
  for (const r of rivals) r.spec.top = spec.top;
  gridUp();
  showRivals(state.mode !== 'menu');
  model.rider.visible = state.mode !== 'menu';
  audio.setEngine(spec.sound);
  $('ride-name').textContent = spec.name;
  $('ride-tag').textContent = spec.tag;
  $('stats').innerHTML = Object.entries(spec.stats).map(([n, v]) => `<div class="stat">${n}<i style="--v:${v * 10}%"></i></div>`).join('');
}
function cycle(step) {
  const keys = Object.keys(VEHICLES);
  audio.start();
  choose(keys[(keys.indexOf(state.key) + step + keys.length) % keys.length]);
}

const showRivals = (on) => rivals.forEach((r) => (r.model.root.visible = on));

/** A tight shadow around the parked bike in the menu, a wide one for the race. */
function shadowReach(metres) {
  Object.assign(sun.shadow.camera, { left: -metres, right: metres, top: metres, bottom: -metres });
  sun.shadow.camera.updateProjectionMatrix();
}

function gridUp() {
  shadowReach(state.mode === 'menu' ? 5 : 34);

  restoreRider();
  player.reset(world.wrap(-13), 0);
  state.s = world.wrap(-13);
  state.total = -13;
  for (const r of rivals) r.reset();
  // settle onto the suspension before anyone sees it
  for (let i = 0; i < 240; i++) player.step(STEP, { throttle: 0, brake: 1, steer: 0, lean: 0, parked: true });
  player.halt();
  player.events.length = 0;
  player.airTime = 0;
  model.dirty(0);
  syncModel(model, player);
}

/** Phones go full screen and stay sideways where the browser allows it; elsewhere the stage turns itself. */
function goLandscape() {
  if (!touch) return;
  const lock = () => screen.orientation?.lock?.('landscape')?.catch(() => {});
  const full = !document.fullscreenElement && document.documentElement.requestFullscreen?.();
  if (full) full.then(lock, () => {}); else lock();
}

function start() {
  goLandscape();
  state.mode = 'countdown';
  audio.start();
  audio.setEngine(VEHICLES[state.key].sound);
  terrain.reset();
  effects.clear();
  gridUp();
  showRivals(true);
  model.rider.visible = true;
  Object.assign(state, { mode: 'countdown', countdown: 3.4, time: 0, score: 0, lap: 1, lapStart: 0, bestLap: 0, crashTimer: 0, offTimer: 0, place: 1, lastBeep: 4 });
  $('menu').hidden = $('results').hidden = $('pause').hidden = $('settings').hidden = true;
  $('hud').hidden = false;
  $('feed').replaceChildren();
  document.activeElement?.blur();
  snapCamera();
}

// the settings screen is reachable from the menu and from the pause sheet
function openSettings() { $('settings').hidden = false; $(state.mode === 'menu' ? 'menu' : 'pause').hidden = true; }
function closeControls() { $('controls').hidden = true; $('menu').hidden = false; $('open-controls').focus({ preventScroll: true }); }
function closeSettings() { $('settings').hidden = true; $(state.mode === 'menu' ? 'menu' : 'pause').hidden = false; }

function toMenu() {
  state.mode = 'menu';
  showRivals(false);
  model.rider.visible = false;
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
  model.rider.position.set(0, 0, 0);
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

const act = (action) => {
  if (action === 'reset') recover();
  else if (action === 'camera') state.camMode = (state.camMode + 1) % 3;
  else if (action === 'mute') $('sound-button').dataset.icon = audio.toggleMute() ? 'muted' : 'sound';
  else if (action === 'menu') {
    if (!$('settings').hidden) closeSettings();
    else if (!$('controls').hidden) closeControls();
    else if (state.mode === 'menu') return;
    else togglePause();
  }
};
const input = createInput(act);

function togglePause() {
  if (state.mode === 'race' || state.mode === 'countdown') {
    state.resume = state.mode;
    state.mode = 'paused';
    $('pause').hidden = false;
    $('count').textContent = '';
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
  const radius = 0.9;
  for (const r of rivals) {
    const dx = player.pos.x - r.pos.x, dz = player.pos.z - r.pos.z, d = Math.hypot(dx, dz);
    if (d > radius * 2 || d < 0.01 || Math.abs(player.pos.y - r.pos.y) > 1.8) continue;
    const push = radius * 2 - d, nx = dx / d, nz = dz / d;
    player.shove(nx * push * 0.5, nz * push * 0.5);
    r.lateral = clamp(r.lateral - (nx * -world.pointAt(r.s).tan.z + nz * world.pointAt(r.s).tan.x) * push, -TRACK_WIDTH / 2, TRACK_WIDTH / 2);
    r.speed *= 0.985;
  }
}

let controls = { throttle: 0, brake: 0, steer: 0, lean: 0, boost: false };
function simulate(dt) {
  const racing = state.mode === 'race';
  controls.guide = guideTo(player, world, state.s, opt.guide);
  const locked = !racing || player.crashed;
  player.step(dt, locked ? { throttle: 0, brake: 1, steer: 0, lean: 0, parked: true } : controls);
  if (state.mode === 'countdown' || state.mode === 'menu') player.halt();
  if (!racing && state.mode !== 'finished') return;

  state.time += dt;
  for (const r of rivals) {
    r.step(dt, true, state.total, state.side);
    if (!r.finished && r.total >= world.length * LAPS) r.finished = state.time;
  }
  if (!racing) return;
  collide();

  const p = world.project(player.pos.x, player.pos.z, state.s);
  state.total += world.delta(p.s, state.s);
  state.s = p.s;
  { const { pos, tan } = world.pointAt(p.s); state.side = (player.pos.x - pos.x) * -tan.z + (player.pos.z - pos.z) * tan.x; }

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
        dipSpeed = -Math.min(2.6, e.impact * 2);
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
let camRise = 0, camGrip = 13, camTip = 0, camTilt = 0, dip = 0, dipSpeed = 0;
function updateCamera(dt, snap) {
  const spec = player.spec;
  if (state.mode === 'menu') {
    const a = performance.now() * 0.00012 + 0.7;
    const d = 1.35 + spec.base * 1.35;
    want.set(player.pos.x + Math.sin(a) * d, player.pos.y + 0.75, player.pos.z + Math.cos(a) * d);
    camPos.copy(want);
    camLook.copy(player.pos);
    camLook.y += 0.2;
  } else {
    // Behind the line of travel and a little late, so the bike swings round in the picture before the view follows it.
    const facing = player.course - player.slide * 0.35;
    dir.set(Math.sin(facing), 0, Math.cos(facing));
    if (!player.crashed) heading.lerp(dir, snap ? 1 : 1 - Math.exp(-dt * 5.5)).normalize();
    const cine = state.camMode === 2, pace = clamp(Math.abs(player.speed) / spec.top, 0, 1.3);
    const dist = [2.5, 4.2, 6][state.camMode] + spec.base * 0.35 + pace * 0.4;
    const height = [1.45, 2, 0.9][state.camMode];
    // On the ground the view keeps up with the bike. In the air it hangs back, so the bike is seen to leave the ground.
    camGrip = snap ? 13 : lerp(camGrip, player.grounded ? 13 : 2.6, 1 - Math.exp(-dt * (player.grounded ? 3 : 12)));
    camRise = snap ? player.pos.y : lerp(camRise, player.pos.y, 1 - Math.exp(-dt * camGrip));
    camRise = clamp(camRise, player.pos.y - 1.15, player.pos.y + 0.7);
    // and it tips to show the ground that is coming
    const ahead = clamp((world.rideAt(player.pos.x + heading.x * 11, player.pos.z + heading.z * 11) - world.rideAt(player.pos.x, player.pos.z)) * 0.3, -1, 0.9);
    camTip = snap ? ahead : lerp(camTip, ahead, 1 - Math.exp(-dt * 3.5));
    camPos.copy(player.pos).addScaledVector(heading, cine ? -dist * 0.55 : -dist);
    if (cine) camPos.addScaledVector(dir.set(-heading.z, 0, heading.x), dist * 0.85);
    camPos.y = Math.max(camRise + height - camTip * 0.35, world.heightAt(camPos.x, camPos.z) + 0.7);
    camLook.copy(player.pos).addScaledVector(heading, cine ? 0.6 : 4);
    camLook.y = camRise + (cine ? 0.3 : 0.55 + camTip);
  }
  camera.position.copy(camPos);
  state.shake *= Math.exp(-dt * 5);
  // landings push the camera down once and it floats back; only a wipeout rattles it
  const calm = Math.min(dt, 0.03);
  dipSpeed += (-dip * 170 - dipSpeed * 19) * calm;
  dip = snap ? 0 : dip + dipSpeed * calm;
  if (opt.shake) {
    camera.position.y += dip;
    camera.position.x += (Math.random() - 0.5) * state.shake * 0.3;
    camera.position.y += (Math.random() - 0.5) * state.shake * 0.3;
  }
  camera.lookAt(camLook);
  if (state.mode !== 'menu') camera.rotateZ((camTilt = lerp(camTilt, state.camMode === 2 ? 0 : player.lean * 0.15, 1 - Math.exp(-dt * 5))));
  const fast = clamp(Math.abs(player.speed) / spec.top, 0, 1.3);
  camera.fov = lerp(camera.fov, state.mode === 'menu' ? 42 : 60 + fast * 13 + (player.boosting ? 5 : 0), snap ? 1 : 1 - Math.exp(-dt * 4));
  // the menu keeps the bike clear of the buttons
  if (state.mode === 'menu') camera.setViewOffset(stage.clientWidth, stage.clientHeight, -stage.clientWidth * 0.16, stage.clientHeight * 0.1, stage.clientWidth, stage.clientHeight);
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
const outline = new Path2D(), onMap = (p) => [80 - (p.x * 160) / 340, 80 - (p.z * 160) / 340];
world.path.forEach((p, i) => (i % 4 ? 0 : i ? outline.lineTo(...onMap(p)) : outline.moveTo(...onMap(p))));
outline.closePath();
function drawMap() {
  map.clearRect(0, 0, 160, 160);
  map.lineJoin = 'round';
  map.strokeStyle = 'rgba(244,239,230,.55)';
  map.lineWidth = 5;
  map.stroke(outline);
  const dot = (p, color, r) => { map.fillStyle = color; map.beginPath(); map.arc(...onMap(p), r, 0, 7); map.fill(); };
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
let last = performance.now(), smoothDt = 1 / 60, frames = 0, frameTime = 0;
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
    // always simulate exactly up to the picture being drawn, in even steps: leftovers would show as judder
    smoothDt = Math.abs(dt - smoothDt) < 0.004 ? lerp(smoothDt, dt, 0.1) : dt;
    const steps = Math.max(1, Math.round(smoothDt / STEP));
    for (let i = 0; i < steps; i++) simulate(smoothDt / steps);

    handleEvents();
    const fine = opt.distance >= 480, sunlit = opt.shadows > 0;
    model.detail(fine || state.mode === 'menu', sunlit);
    syncModel(model, player, true, dt);
    for (const r of rivals) {
      if (!r.model.root.visible) continue;
      const gap = r.pos.distanceTo(camPos);
      r.model.detail(gap < (fine ? 16 : 8), sunlit && gap < 38, state.mode === 'countdown' || gap > 2.2); // never fills the screen
      syncModel(r.model, r, gap > 2.2 && gap < (fine ? 12 : 6), dt);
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

  // the shadow map covers what is ahead, where it can be seen
  follow(state.mode === 'menu' ? player.pos : want.copy(player.pos).addScaledVector(heading, 22));
  sky.position.copy(camera.position);
  props.cull(camera.position);
  terrain.cull(camera.position, opt.distance);
  water.update(camera.position);
  watchSpeed(raw);
  post.render(now, rush);
}

// ---------- menu wiring ----------
$('go').addEventListener('click', start);
$('again').addEventListener('click', start);
$('to-menu').addEventListener('click', toMenu);
$('quit').addEventListener('click', toMenu);
$('resume').addEventListener('click', togglePause);
$('restart').addEventListener('click', start);
$('previous').addEventListener('click', () => cycle(-1));
$('next').addEventListener('click', () => cycle(1));
$('open-settings').addEventListener('click', openSettings);
$('open-controls').addEventListener('click', () => { $('menu').hidden = true; $('controls').hidden = false; $('controls-back').focus({ preventScroll: true }); });
$('controls-back').addEventListener('click', closeControls);
addEventListener('keydown', (e) => {
  if ($('menu').hidden) return;
  if (e.code === 'ArrowLeft') cycle(-1);
  if (e.code === 'ArrowRight') cycle(1);
});
$('pause-settings').addEventListener('click', openSettings);
$('settings-back').addEventListener('click', closeSettings);
settings.mount($('options'), applySettings);
$('gpu').textContent = `${gpu.api}${gpu.name ? ' · ' + gpu.name : ''}`;
$('gpu-warning').hidden = !gpu.software;
for (const [id, action] of [['pause-button', 'menu'], ['camera-button', 'camera'], ['reset-button', 'reset'], ['sound-button', 'mute']]) {
  $(id).addEventListener('click', () => { act(action); $(id).blur(); });
}
if (touch) document.body.classList.add('touch');
applySettings();

// a new published version reloads the page: remember which ride was picked
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ key: state.key }));
await Promise.all([loadBikes(), document.fonts.load('400 32px Anton')]);
layDirt();
rivals = createRivals(scene, world);
function boot(data) {
  choose(VEHICLES[data?.key] ? data.key : 'light');
  snapCamera();
  renderer.setAnimationLoop(frame);
  $('loading').remove();
}
if (hot?.ready) hot.ready(boot);
else boot(hot?.data);
// makes the hosted game installable and playable offline; refused harmlessly anywhere without sw.js
if (import.meta.env.PROD && navigator.serviceWorker) navigator.serviceWorker.register('./sw.js').catch(() => {});
window.__game = { state, world, renderer, camera, start, choose, recover, get model() { return model; }, get rivals() { return rivals; }, snapCamera, get player() { return player; } };
