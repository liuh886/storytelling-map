/*
 * Original procedural score, 宫调式 pentatonic in D. No audio files.
 *
 * Layers
 *   drone     two detuned low sines (D2/A2) through a slow lowpass LFO
 *   pluck     古琴-like Karplus-Strong, sparse, humanized ±30 ms
 *   breath    箫-like filtered noise + sine with slow vibrato
 *   drum      战鼓 low sine pitch-drop + filtered noise, doubled tempo in battle
 *   bell      钟 FM bell for the epilogue
 *   ambience  wind + river beds, very quiet
 *
 * Everything routes to the engine's music bus except ambience, which uses the
 * ambience bus. All levels are deliberately low: the score supports the film,
 * it never competes with the map.
 *
 * In fallback mode (no AudioContext) every method is a safe no-op; the visual
 * beat grid keeps running through the engine.
 */

export const SCORE_MIX = Object.freeze({
  /* Bus trim: the authored voices are deliberately low; without this the
   * score peaks around -35 dBFS and reads as silence. */
  trim: 12,
  drone: 0.10,
  pluck: 0.22,
  breath: 0.07,
  drum: 0.44,
  bell: 0.22,
  wind: 0.06,
  river: 0.05,
  duckGain: 0.32,
  duckRelease: 0.35,
});

// 宫调式 (D gong) pentatonic: D E F# A B, across three octaves.
export const PENTATONIC = Object.freeze([
  { name: 'D3', freq: 146.83 },
  { name: 'E3', freq: 164.81 },
  { name: 'F#3', freq: 185.0 },
  { name: 'A3', freq: 220.0 },
  { name: 'B3', freq: 246.94 },
  { name: 'D4', freq: 293.66 },
  { name: 'E4', freq: 329.63 },
  { name: 'F#4', freq: 369.99 },
  { name: 'A4', freq: 440.0 },
  { name: 'B4', freq: 493.88 },
  { name: 'D5', freq: 587.33 },
]);

const PLUCK_WEIGHTS = [3, 2, 2, 3, 1, 4, 2, 2, 3, 1, 1];

function clamp01(v) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

function smoothstep(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * @param {ReturnType<import('./engine.js').createAudioEngine>} engine
 * @param {object} [options]
 * @param {number} [options.intensity=0.35]  0 = still, 1 = battle
 * @param {boolean} [options.battle=false]
 * @param {boolean} [options.autoStart=false] start scheduling immediately
 */
export function createScore(engine, options = {}) {
  if (!engine || typeof engine !== 'object') {
    throw new TypeError('createScore(engine): an audio engine is required');
  }

  let ctx = null;
  let trim = null;
  let built = false;
  let running = false;
  let active = false;
  let disposed = false;

  let intensityTarget = clamp01(options.intensity ?? 0.35);
  let intensityRamp = null;
  let battleFlag = options.battle === true;

  let autoTimer = null;
  let duckTimer = null;
  const timers = new Set();
  const cursors = { pluck: 0, drum: 0, breath: 0 };
  let lastDegree = 5;

  let droneBus = null;
  let droneFilter = null;
  let windGain = null;
  let riverGain = null;
  let noiseBuffer = null;
  const persistentNodes = [];
  const ksCache = new Map();

  let windRatio = 1;
  let riverRatio = 0.6;

  const fallback = () => engine.mode !== 'webaudio' || !engine.ctx;

  /* ------------------------------------------------------------- synthesis */

  function makeNoiseBuffer(seconds = 4) {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    // Softened noise: a one-pole lowpass over white noise, then DC removal.
    let dc = 0;
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.35 + white * 0.65;
      data[i] = prev;
      dc += prev;
    }
    dc /= length;
    for (let i = 0; i < length; i++) data[i] -= dc;
    return buffer;
  }

  /**
   * Karplus-Strong: noise burst into a delay line with a one-pole lowpass in
   * the feedback path. Cached per frequency; buffers are short (1.8–3.2 s).
   */
  function ksBuffer(freq) {
    const key = Math.round(freq * 10) / 10;
    const cached = ksCache.get(key);
    if (cached) return cached;

    const sr = ctx.sampleRate;
    const duration = freq < 180 ? 3.2 : freq < 320 ? 2.6 : 2.0;
    const length = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, length, sr);
    const out = buffer.getChannelData(0);

    const n = Math.max(2, Math.round(sr / freq));
    const delay = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const white = Math.random() * 2 - 1;
      lp = lp * 0.55 + white * 0.45;
      delay[i] = lp;
    }
    // Remove the DC the lowpassed burst leaves behind.
    let mean = 0;
    for (let i = 0; i < n; i++) mean += delay[i];
    mean /= n;
    for (let i = 0; i < n; i++) delay[i] -= mean;

    const damping = freq < 200 ? 0.9975 : freq < 380 ? 0.996 : 0.9935;
    let idx = 0;
    for (let i = 0; i < length; i++) {
      const cur = delay[idx];
      const next = delay[(idx + 1) % n];
      out[i] = cur;
      delay[idx] = (cur + next) * 0.5 * damping;
      idx = (idx + 1) % n;
    }

    // Gentle overall decay + click-free ends, then normalize.
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const fadeIn = Math.min(1, t / 0.004);
      const fadeOut = Math.min(1, (length - i) / (sr * 0.05));
      out[i] *= Math.exp(-t * 0.75) * fadeIn * fadeOut;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    if (peak > 0.0001) {
      const scale = 0.85 / peak;
      for (let i = 0; i < length; i++) out[i] *= scale;
    }
    ksCache.set(key, buffer);
    return buffer;
  }

  function buildDrone() {
    const oscD = ctx.createOscillator();
    oscD.type = 'sine';
    oscD.frequency.value = 73.416; // D2
    oscD.detune.value = -4;

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = 110.0; // A2
    oscA.detune.value = 5;

    const gainD = ctx.createGain();
    gainD.gain.value = 0.5;
    const gainA = ctx.createGain();
    gainA.gain.value = 0.35;

    droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 260;
    droneFilter.Q.value = 0.7;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.045;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 110;

    droneBus = ctx.createGain();
    droneBus.gain.value = 0;

    oscD.connect(gainD).connect(droneFilter);
    oscA.connect(gainA).connect(droneFilter);
    lfo.connect(lfoDepth).connect(droneFilter.frequency);
    droneFilter.connect(droneBus).connect(trim);

    for (const node of [oscD, oscA, lfo]) {
      node.start();
      persistentNodes.push(node);
    }
    persistentNodes.push(gainD, gainA, droneFilter, lfoDepth, droneBus);
  }

  function buildAmbience() {
    const ambBus = engine.buses?.ambience;
    if (!ambBus) return;

    // Wind: bandpassed noise, breathy, with a very slow filter drift.
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 480;
    windFilter.Q.value = 0.55;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.06;
    const windLfoDepth = ctx.createGain();
    windLfoDepth.gain.value = 190;
    windLfo.connect(windLfoDepth).connect(windFilter.frequency);
    wind.connect(windFilter).connect(windGain).connect(ambBus);

    // River: narrow band, quieter, slightly faster drift.
    const river = ctx.createBufferSource();
    river.buffer = noiseBuffer;
    river.loop = true;
    river.playbackRate.value = 1.13;
    const riverFilter = ctx.createBiquadFilter();
    riverFilter.type = 'bandpass';
    riverFilter.frequency.value = 1150;
    riverFilter.Q.value = 3.2;
    riverGain = ctx.createGain();
    riverGain.gain.value = 0;
    const riverLfo = ctx.createOscillator();
    riverLfo.type = 'sine';
    riverLfo.frequency.value = 0.11;
    const riverLfoDepth = ctx.createGain();
    riverLfoDepth.gain.value = 260;
    riverLfo.connect(riverLfoDepth).connect(riverFilter.frequency);
    river.connect(riverFilter).connect(riverGain).connect(ambBus);

    for (const node of [wind, river, windLfo, riverLfo]) {
      node.start();
      persistentNodes.push(node);
    }
    persistentNodes.push(windFilter, windGain, windLfoDepth, riverFilter, riverGain, riverLfoDepth);
  }

  function build() {
    if (built || disposed) return built;
    if (fallback()) return false;
    ctx = engine.ctx;
    const musicBus = engine.buses?.music;
    if (!ctx || !musicBus) return false;

    try {
      trim = ctx.createGain();
      trim.gain.value = SCORE_MIX.trim;
      trim.connect(musicBus);

      noiseBuffer = makeNoiseBuffer(4);
      buildDrone();
      buildAmbience();

      built = true;
      return true;
    } catch (err) {
      console.warn('[score] build failed', err);
      teardown();
      return false;
    }
  }

  /* --------------------------------------------------------------- voices */

  function noteAt(index) {
    const i = ((index % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length;
    return PENTATONIC[i];
  }

  function pickDegree(level, battle) {
    let weights = PLUCK_WEIGHTS;
    if (battle) {
      // Battle leans on the upper octave; still pentatonic, still restrained.
      weights = [1, 1, 1, 2, 1, 4, 2, 2, 4, 2, 2];
    } else if (level < 0.3) {
      weights = [4, 1, 1, 4, 1, 3, 1, 1, 2, 1, 0];
    }
    let total = 0;
    for (const w of weights) total += w;
    let r = Math.random() * total;
    let chosen = 5;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) { chosen = i; break; }
    }
    if (chosen === lastDegree) chosen = (chosen + 3) % PENTATONIC.length;
    lastDegree = chosen;
    return chosen;
  }

  function playPluck(degree, when, velocity = 1) {
    if (!running || !active || fallback() || !ctx || !trim) return;
    const picked = degree == null ? pickDegree(currentIntensity(), isBattle()) : degree;
    const note = typeof picked === 'number' ? noteAt(picked) : picked;
    const t = Math.max(ctx.currentTime + 0.005, Number.isFinite(when) ? when : ctx.currentTime + 0.01);
    const buffer = ksBuffer(note.freq);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.998 + Math.random() * 0.004;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(9000, note.freq * 9);
    lp.Q.value = 0.4;

    const gain = ctx.createGain();
    const peak = SCORE_MIX.pluck * Math.max(0.2, Math.min(1.4, velocity));
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);

    let tail = gain;
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * 0.35;
      gain.connect(pan);
      tail = pan;
    }
    src.connect(lp).connect(gain);
    tail.connect(trim);
    src.start(t);
    src.stop(t + 2.0);
    src.onended = () => {
      try { src.disconnect(); lp.disconnect(); gain.disconnect(); tail.disconnect(); } catch { /* gone */ }
    };
  }

  function playBreath(noteFreq = 440, when) {
    if (!running || !active || fallback() || !ctx || !trim) return;
    const t = Math.max(ctx.currentTime + 0.01, Number.isFinite(when) ? when : ctx.currentTime + 0.02);
    const dur = 3.2;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(700, t);
    bp.frequency.linearRampToValueAtTime(noteFreq * 2.4, t + 0.7);
    bp.frequency.linearRampToValueAtTime(noteFreq * 2.0, t + dur);
    bp.Q.value = 2.2;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(SCORE_MIX.breath, t + 0.5);
    ng.gain.linearRampToValueAtTime(SCORE_MIX.breath * 0.55, t + dur * 0.7);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(bp).connect(ng).connect(trim);
    src.start(t, Math.random() * 0.55, dur + 0.1);

    // A quiet sine core with slow vibrato gives the 箫 its pitch.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = noteFreq;
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.6;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = 5.5;
    vib.connect(vibDepth).connect(osc.detune);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(SCORE_MIX.breath * 0.28, t + 0.7);
    og.gain.linearRampToValueAtTime(SCORE_MIX.breath * 0.16, t + dur * 0.75);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(og).connect(trim);
    osc.start(t);
    vib.start(t);
    osc.stop(t + dur + 0.1);
    vib.stop(t + dur + 0.1);
    osc.onended = () => {
      try { src.disconnect(); bp.disconnect(); ng.disconnect(); osc.disconnect(); og.disconnect(); vib.disconnect(); vibDepth.disconnect(); } catch { /* gone */ }
    };
  }

  function playDrum(velocity = 1, when) {
    if (!running || !active || fallback() || !ctx || !trim) return;
    const t = Math.max(ctx.currentTime + 0.005, Number.isFinite(when) ? when : ctx.currentTime + 0.01);
    const v = Math.max(0.05, Math.min(1.4, velocity));

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(108, t);
    osc.frequency.exponentialRampToValueAtTime(41, t + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(SCORE_MIX.drum * v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    osc.connect(g).connect(trim);
    osc.start(t);
    osc.stop(t + 0.7);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* gone */ }
    };

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 380;
    bp.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(SCORE_MIX.drum * 0.35 * v, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    src.connect(bp).connect(ng).connect(trim);
    src.start(t, Math.random() * 1.5, 0.25);
    src.onended = () => {
      try { src.disconnect(); bp.disconnect(); ng.disconnect(); } catch { /* gone */ }
    };
  }

  function playBell(when) {
    if (!running || !active || fallback() || !ctx || !trim) return;
    const t = Math.max(ctx.currentTime + 0.01, Number.isFinite(when) ? when : ctx.currentTime + 0.02);
    const fundamental = 196.0; // G3, a quiet bell under D

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = fundamental;
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.value = fundamental * 2.76; // inharmonic FM ratio
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(620, t);
    modGain.gain.exponentialRampToValueAtTime(8, t + 4.8);
    mod.connect(modGain).connect(carrier.frequency);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(SCORE_MIX.bell, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 6.0);
    carrier.connect(g).connect(trim);
    carrier.start(t);
    mod.start(t);
    carrier.stop(t + 6.1);
    mod.stop(t + 6.1);
    carrier.onended = () => {
      try { carrier.disconnect(); mod.disconnect(); modGain.disconnect(); g.disconnect(); } catch { /* gone */ }
    };
  }

  /* ------------------------------------------------------------- scheduling */

  function currentIntensity() {
    if (!intensityRamp) return intensityTarget;
    const b = engine.now();
    const span = intensityRamp.endBeat - intensityRamp.startBeat;
    if (span <= 0) return intensityRamp.to;
    const t = smoothstep((b - intensityRamp.startBeat) / span);
    return intensityRamp.from + (intensityRamp.to - intensityRamp.from) * t;
  }

  function isBattle(level = currentIntensity()) {
    return battleFlag || level >= 0.7;
  }

  function pluckGap(level) {
    if (isBattle(level)) return 1.2 + Math.random() * 0.8;
    return 2.0 + (1 - level) * 1.6 + Math.random() * 0.4;
  }

  function breathGap(level) {
    return (isBattle(level) ? 10 : 14) + Math.random() * 8;
  }

  function schedulePluck(beat, level) {
    if (!ctx) return;
    const humanize = (Math.random() * 2 - 1) * 0.03; // ±30 ms
    const accent = Math.abs(beat - Math.round(beat)) < 0.01 ? 0.12 : 0;
    const when = Math.max(ctx.currentTime + 0.02, engine.timeAtBeat(beat) + humanize);
    const velocity = (0.7 + Math.random() * 0.3 + accent) * (0.85 + level * 0.3);
    playPluck(pickDegree(level, isBattle(level)), when, velocity);
  }

  function resyncCursors() {
    const b = engine.now();
    cursors.pluck = b + 0.6;
    cursors.drum = b + 0.1;
    cursors.breath = b + 3 + Math.random() * 3;
  }

  function tick() {
    if (!running || !active || disposed || fallback() || !ctx || !engine.isPlaying()) return;
    const b = engine.now();
    const horizon = b + 0.7;
    const level = currentIntensity();
    const battle = isBattle(level);

    if (cursors.pluck < b - 0.3) cursors.pluck = b + 0.4;
    if (cursors.breath < b - 0.3) cursors.breath = b + 2;
    if (cursors.drum < b - 0.3) cursors.drum = b + 0.05;

    let guard = 0;
    while (cursors.pluck <= horizon && guard++ < 8) {
      schedulePluck(cursors.pluck, level);
      cursors.pluck += pluckGap(level);
    }

    if (battle && active) {
      guard = 0;
      while (cursors.drum <= horizon && guard++ < 16) {
        const onBeat = Math.abs(cursors.drum - Math.round(cursors.drum)) < 0.01;
        playDrum(onBeat ? 0.95 : 0.42, engine.timeAtBeat(cursors.drum));
        cursors.drum += 0.5; // tempo doubles in battle: two strokes per master beat
      }
    } else {
      cursors.drum = Math.max(cursors.drum, b + 0.5);
    }

    guard = 0;
    while (cursors.breath <= horizon && guard++ < 4) {
      const note = Math.random() < 0.5 ? 440 : 587.33;
      playBreath(note, engine.timeAtBeat(cursors.breath) + (Math.random() * 2 - 1) * 0.02);
      cursors.breath += breathGap(level);
    }
  }

  function setActive(value) {
    active = Boolean(value) && running;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (droneBus) {
      const g = droneBus.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(active ? SCORE_MIX.drone : 0, t, active ? 0.8 : 0.35);
    }
    if (windGain) {
      const g = windGain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(active ? SCORE_MIX.wind * windRatio : 0, t, 0.5);
    }
    if (riverGain) {
      const g = riverGain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(active ? SCORE_MIX.river * riverRatio : 0, t, 0.5);
    }
    if (active) resyncCursors();
  }

  function start() {
    if (disposed || running) return false;
    running = true;
    if (!build()) {
      // Fallback clock: keep the flags so callers can inspect intent.
      running = false;
      active = false;
      return false;
    }
    setActive(true);
    if (autoTimer === null) autoTimer = setInterval(tick, 65);
    tick();
    return true;
  }

  function stop() {
    running = false;
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    setActive(false);
  }

  function releaseDuck() {
    if (!ctx || !trim) return;
    trim.gain.cancelScheduledValues(ctx.currentTime);
    trim.gain.setTargetAtTime(SCORE_MIX.trim, ctx.currentTime, SCORE_MIX.duckRelease);
  }

  function duck(beats = 1.5) {
    if (!ctx || !trim || !running) return;
    const t = ctx.currentTime;
    trim.gain.cancelScheduledValues(t);
    trim.gain.setTargetAtTime(SCORE_MIX.trim * SCORE_MIX.duckGain, t, 0.06);
    const seconds = Math.max(1, Number.isFinite(beats) ? beats : 1.5) * engine.secondsPerBeat;
    if (duckTimer !== null) {
      clearTimeout(duckTimer);
      timers.delete(duckTimer);
    }
    duckTimer = setTimeout(() => {
      timers.delete(duckTimer);
      duckTimer = null;
      releaseDuck();
    }, seconds * 1000);
    timers.add(duckTimer);
  }

  function setIntensity(value, overBeats = 0) {
    const to = clamp01(value);
    const from = currentIntensity();
    const b = engine.now();
    const span = Math.max(0, Number.isFinite(overBeats) ? overBeats : 0);
    intensityTarget = to;
    intensityRamp = span > 0 ? { from, to, startBeat: b, endBeat: b + span } : null;
    return to;
  }

  function setBattle(value) {
    battleFlag = Boolean(value);
    if (battleFlag) cursors.drum = engine.now() + 0.05;
    return battleFlag;
  }

  function setAmbience({ wind, river } = {}, overBeats = 0) {
    if (Number.isFinite(wind)) windRatio = clamp01(wind);
    if (Number.isFinite(river)) riverRatio = clamp01(river);
    if (!ctx) return { wind: windRatio, river: riverRatio };
    const seconds = Math.max(0.05, (Number.isFinite(overBeats) ? overBeats : 0) * engine.secondsPerBeat);
    const t = ctx.currentTime;
    if (windGain) {
      const target = active ? SCORE_MIX.wind * windRatio : 0;
      windGain.gain.cancelScheduledValues(t);
      windGain.gain.linearRampToValueAtTime(target, t + seconds);
    }
    if (riverGain) {
      const target = active ? SCORE_MIX.river * riverRatio : 0;
      riverGain.gain.cancelScheduledValues(t);
      riverGain.gain.linearRampToValueAtTime(target, t + seconds);
    }
    return { wind: windRatio, river: riverRatio };
  }

  function teardown() {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    duckTimer = null;
    for (const node of persistentNodes) {
      try { if (typeof node.stop === 'function') node.stop(); } catch { /* already stopped */ }
      try { node.disconnect(); } catch { /* already gone */ }
    }
    persistentNodes.length = 0;
    try { trim?.disconnect(); } catch { /* gone */ }
    trim = null;
    droneBus = null;
    droneFilter = null;
    windGain = null;
    riverGain = null;
    noiseBuffer = null;
    ksCache.clear();
    ctx = null;
    built = false;
    active = false;
  }

  function dispose() {
    if (disposed) return;
    stop();
    offTransport();
    teardown();
    disposed = true;
  }

  const offTransport = engine.onTransport?.((event) => {
    if (event.type === 'mode' && event.mode === 'fallback') {
      // The engine closed its AudioContext; drop our nodes without touching
      // their AudioParams (which may already be invalid).
      running = false;
      if (autoTimer !== null) {
        clearInterval(autoTimer);
        autoTimer = null;
      }
      teardown();
      return;
    }
    if (event.type === 'play' || event.type === 'seek') {
      if (running) setActive(true);
    } else if (event.type === 'pause' || event.type === 'stop') {
      if (running) setActive(false);
    }
  }) || (() => {});

  if (options.autoStart === true) {
    // Defer: the caller should play the engine first.
    setTimeout(() => { if (!disposed) start(); }, 0);
  }

  if (options.intensity != null) intensityTarget = clamp01(options.intensity);

  return {
    get mode() { return fallback() ? 'fallback' : built ? 'webaudio' : 'idle'; },
    get running() { return running; },
    get active() { return active; },
    get battle() { return isBattle(); },
    get context() { return ctx; },
    getIntensity: currentIntensity,
    setIntensity,
    setBattle,
    setAmbience,
    duck,
    start,
    stop,
    playPluck,
    playBreath,
    playDrum,
    playBell,
    dispose,
  };
}

export default createScore;
