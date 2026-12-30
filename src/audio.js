// Synthesised engines: no samples to load or license.
const PROFILES = {
  v8: { idle: 38, max: 150, gears: 4, voices: [['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 1.51, 0.18]], cut: 900, noise: 0.14 },
  twostroke: { idle: 62, max: 330, gears: 5, voices: [['sawtooth', 1, 0.45], ['square', 2.01, 0.2], ['sawtooth', 3.02, 0.12]], cut: 3200, noise: 0.08, ring: true },
  electric: { idle: 90, max: 880, gears: 1, voices: [['sine', 1, 0.35], ['triangle', 2.4, 0.14], ['sine', 5.1, 0.05]], cut: 5000, noise: 0.03 },
};

export function createAudio() {
  let ctx, master, engine, wind, mud, muted = false, volume = 0.7;
  const level = () => (muted ? 0 : volume * 0.72);

  function noiseSource() {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start();
    return src;
  }
  function filtered(type, freq) {
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = type;
    filter.frequency.value = freq;
    gain.gain.value = 0;
    noiseSource().connect(filter).connect(gain).connect(master);
    return { filter, gain };
  }

  return {
    start() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = level();
        master.connect(ctx.destination);
        wind = filtered('lowpass', 500);
        mud = filtered('bandpass', 320);
      }
      ctx.resume().catch(() => {});
    },
    setEngine(kind) {
      if (!ctx) return;
      engine?.stop();
      const p = PROFILES[kind];
      const out = ctx.createGain(), filter = ctx.createBiquadFilter(), shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * (kind === 'electric' ? 1 : 3));
      shaper.curve = curve;
      filter.type = 'lowpass';
      out.gain.value = 0;
      shaper.connect(filter).connect(out).connect(master);
      const lfo = ctx.createOscillator(), lfoGain = ctx.createGain(), am = ctx.createGain();
      am.gain.value = 1;
      lfo.connect(lfoGain).connect(am.gain);
      lfoGain.gain.value = p.ring ? 0.45 : kind === 'v8' ? 0.3 : 0;
      lfo.start();
      am.connect(shaper);
      const oscs = p.voices.map(([type, mult, vol]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        g.gain.value = vol;
        o.connect(g).connect(am);
        o.start();
        return { o, mult };
      });
      const hiss = filtered('highpass', 1800);
      engine = {
        p, out, filter, oscs, lfo, hiss, rpm: 0,
        stop() { oscs.forEach((v) => v.o.stop()); lfo.stop(); out.disconnect(); hiss.gain.disconnect(); },
      };
    },
    update(dt, v, throttle, running) {
      if (!ctx || !engine) return;
      const t = ctx.currentTime, p = engine.p;
      const speed = Math.abs(v.speed) / v.spec.top;
      let rpm;
      if (p.gears === 1) rpm = speed;
      else {
        const g = Math.min(p.gears - 1, Math.floor(speed * p.gears));
        rpm = 0.25 + 0.75 * (speed * p.gears - g);
        if (speed < 0.06) rpm = throttle * 0.4;
      }
      if (!v.grounded && throttle) rpm = 1;
      engine.rpm += (rpm - engine.rpm) * Math.min(1, dt * 10);
      const f = p.idle + (p.max - p.idle) * engine.rpm;
      for (const { o, mult } of engine.oscs) o.frequency.setTargetAtTime(f * mult, t, 0.02);
      engine.lfo.frequency.setTargetAtTime(f * (p.ring ? 0.25 : 0.5), t, 0.05);
      engine.filter.frequency.setTargetAtTime(p.cut * (0.35 + throttle * 0.65), t, 0.05);
      const live = running && !v.crashed ? 1 : 0;
      const load = p.gears === 1 ? 0.08 + engine.rpm * 0.5 + throttle * 0.35 : 0.3 + throttle * 0.55;
      engine.out.gain.setTargetAtTime(live * load * 0.5, t, 0.05);
      engine.hiss.gain.gain.setTargetAtTime(live * p.noise * throttle * 0.6, t, 0.05);
      wind.gain.gain.setTargetAtTime(live * Math.min(0.5, speed * speed * 0.5 + (v.grounded ? 0 : 0.12)), t, 0.1);
      const slip = v.wheels.reduce((a, w) => a + (w.contact ? w.slip * (0.4 + w.mud) : 0), 0) / v.wheels.length;
      mud.gain.gain.setTargetAtTime(live * Math.min(0.9, slip * Math.min(1, speed * 5 + throttle)), t, 0.05);
    },
    thud(strength) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(28, t + 0.25);
      g.gain.setValueAtTime(Math.min(0.9, 0.3 + strength * 0.35), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + 0.4);
    },
    beep(freq, seconds = 0.18) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + seconds);
    },
    silence() {
      if (!ctx || !engine) return;
      for (const g of [engine.out.gain, engine.hiss.gain.gain, wind.gain.gain, mud.gain.gain]) g.setTargetAtTime(0, ctx.currentTime, 0.05);
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = level();
      return muted;
    },
    setVolume(v) {
      volume = v;
      if (master) master.gain.value = level();
    },
  };
}
