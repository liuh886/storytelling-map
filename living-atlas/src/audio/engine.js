/*
 * WebAudio engine + master beat clock for 会讲故事的地图 / Living Atlas.
 *
 * At the base tempo of 60 BPM one beat is exactly one second, so the authored
 * chapter weights (6/7/6/8/44/7 = 78) are also seconds. Music is the master
 * clock: visuals read `now()` in beats and subscribe with `onBeat()`.
 *
 * Graph:  music/ambience/sfx gains -> master gain -> limiter -> destination.
 *
 * If AudioContext is missing, creation fails, or the context cannot be resumed
 * (autoplay policy), the engine permanently switches to a performance.now()
 * clock with the same API. `engine.mode` reports 'webaudio' or 'fallback'.
 */

export const BASE_BPM = 60;
export const BEATS_PER_CHAPTER = Object.freeze([6, 7, 6, 8, 44, 7]);
export const TOTAL_BEATS = 78;

export const DEFAULT_BUS_LEVELS = Object.freeze({
  music: 0.55,
  ambience: 0.28,
  sfx: 0.7,
});

export const DEFAULT_MASTER_LEVEL = 0.85;

const BUS_NAMES = Object.freeze(['music', 'ambience', 'sfx']);

function clamp01(v) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

function monoNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

/**
 * Create the audio engine.
 *
 * @param {object} [options]
 * @param {number} [options.bpm=60]           base tempo (60 => 1 beat = 1s)
 * @param {boolean} [options.startOnGesture=true] best-effort resume at creation when false
 * @param {number} [options.lookaheadMs=120]  scheduler lookahead window
 * @param {number} [options.tickMs=20]        scheduler wake interval
 * @param {number} [options.masterLevel=0.85]
 * @param {object} [options.levels]           per-bus initial levels
 */
export function createAudioEngine(options = {}) {
  const bpm = Number.isFinite(options.bpm) && options.bpm > 0 ? options.bpm : BASE_BPM;
  const startOnGesture = options.startOnGesture !== false;
  const lookaheadMs = Math.max(20, options.lookaheadMs ?? 120);
  const tickMs = Math.max(8, options.tickMs ?? 20);
  const secondsPerBeat = 60 / bpm;
  const beatMs = secondsPerBeat * 1000;

  const Ctx = getAudioContextCtor();
  let mode = Ctx ? 'webaudio' : 'fallback';
  let fallbackReason = Ctx ? '' : 'AudioContext unavailable';

  let ctx = null;
  let master = null;
  let limiter = null;
  let buses = null;
  const analysers = new Map();
  const analyserBuffers = new Map();

  let masterLevel = clamp01(options.masterLevel ?? DEFAULT_MASTER_LEVEL);
  let muted = false;
  const busLevels = {
    music: clamp01(options.levels?.music ?? DEFAULT_BUS_LEVELS.music),
    ambience: clamp01(options.levels?.ambience ?? DEFAULT_BUS_LEVELS.ambience),
    sfx: clamp01(options.levels?.sfx ?? DEFAULT_BUS_LEVELS.sfx),
  };

  // transport state: 'idle' | 'playing' | 'paused'
  let state = 'idle';
  let frozenBeat = 0;
  let anchorBeat = 0;
  let anchorCtxTime = 0;
  let anchorPerfMs = monoNow();

  let nextBeat = 0;
  let schedulerTimer = null;
  const pendingTimers = new Set();
  const beatCallbacks = new Set();
  const transportCallbacks = new Set();

  let disposed = false;

  /* ------------------------------------------------------------------ graph */

  function applyGain(param, value, timeConstant = 0.03) {
    if (!param || !ctx) return;
    const t = ctx.currentTime;
    try {
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, Math.max(0.005, timeConstant));
    } catch {
      param.value = value;
    }
  }

  function buildGraph() {
    master = ctx.createGain();
    master.gain.value = muted ? 0 : masterLevel;

    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 8;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;

    buses = {};
    for (const name of BUS_NAMES) {
      const gain = ctx.createGain();
      gain.gain.value = busLevels[name];
      gain.connect(master);
      buses[name] = gain;
    }
    master.connect(limiter);
    limiter.connect(ctx.destination);
  }

  function teardownGraph() {
    for (const a of analysers.values()) {
      try { a.disconnect(); } catch { /* already gone */ }
    }
    analysers.clear();
    analyserBuffers.clear();
    if (buses) {
      for (const b of Object.values(buses)) {
        try { b.disconnect(); } catch { /* already gone */ }
      }
    }
    try { master?.disconnect(); } catch { /* already gone */ }
    try { limiter?.disconnect(); } catch { /* already gone */ }
    const dying = ctx;
    ctx = null;
    master = null;
    limiter = null;
    buses = null;
    if (dying) {
      try {
        const p = dying.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
  }

  function ensureContext() {
    if (disposed || mode === 'fallback') return null;
    if (ctx) return ctx;
    if (!Ctx) {
      switchToFallback('AudioContext unavailable');
      return null;
    }
    try {
      ctx = new Ctx({ latencyHint: 'interactive' });
      buildGraph();
      return ctx;
    } catch (err) {
      switchToFallback(`context-create-failed: ${err?.message || err}`);
      return null;
    }
  }

  /* ------------------------------------------------------------- beat clock */

  function computeBeat() {
    if (state !== 'playing') return frozenBeat;
    if (mode === 'webaudio' && ctx) {
      return anchorBeat + (ctx.currentTime - anchorCtxTime) / secondsPerBeat;
    }
    return anchorBeat + (monoNow() - anchorPerfMs) / beatMs;
  }

  function now() {
    return computeBeat();
  }

  function beatToPerfMs(beat) {
    return anchorPerfMs + (beat - anchorBeat) * beatMs;
  }

  /**
   * Clock time for a beat position, in seconds.
   * webaudio: AudioContext.currentTime domain (usable with AudioNode scheduling).
   * fallback: performance.now() / 1000 domain (visual only).
   */
  function timeAtBeat(beat) {
    if (mode === 'webaudio' && ctx) {
      return anchorCtxTime + (beat - anchorBeat) * secondsPerBeat;
    }
    return beatToPerfMs(beat) / 1000;
  }

  /* -------------------------------------------------------------- scheduler */

  function emitTransport(type, extra = {}) {
    const event = {
      type,
      beat: now(),
      mode,
      bpm,
      ...extra,
    };
    for (const cb of transportCallbacks) {
      try { cb(event); } catch (err) { console.warn('[audio] transport callback failed', err); }
    }
  }

  function dispatchBeat(beat) {
    const wall = monoNow();
    const actual = now();
    const lateMs = (actual - beat) * beatMs;
    const payload = {
      beat,
      time: wall,
      ideal: wall - lateMs,
      audioTime: mode === 'webaudio' && ctx ? ctx.currentTime : null,
      late: lateMs,
      lateBeats: actual - beat,
      now: actual,
      mode,
      bpm,
    };
    for (const cb of beatCallbacks) {
      try { cb(payload); } catch (err) { console.warn('[audio] beat callback failed', err); }
    }
  }

  function scheduleBeat(beat, delayMs) {
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      if (state !== 'playing' || disposed) return;
      // The AudioContext clock can lag or drift from wall time (device changes,
      // headless sinks, tab throttling). If the timer woke us before the
      // musical beat, wait out the remaining audio time and re-check.
      const behind = (beat - now()) * beatMs;
      if (behind > 2) {
        scheduleBeat(beat, Math.min(behind, 40));
        return;
      }
      dispatchBeat(beat);
    }, Math.max(0, delayMs));
    pendingTimers.add(timer);
  }

  function schedulerTick() {
    if (state !== 'playing' || disposed) return;
    const b = now();
    const horizonBeats = (lookaheadMs / 1000) / secondsPerBeat;
    let guard = 0;
    while (nextBeat <= b + horizonBeats && guard++ < 64) {
      let remainingMs;
      if (mode === 'webaudio' && ctx) {
        const targetAudio = anchorCtxTime + (nextBeat - anchorBeat) * secondsPerBeat;
        remainingMs = (targetAudio - ctx.currentTime) * 1000;
      } else {
        const targetPerf = anchorPerfMs + (nextBeat - anchorBeat) * beatMs;
        remainingMs = targetPerf - monoNow();
      }
      if (remainingMs < -50) {
        // Missed while the tab was throttled: skip instead of firing a late beat.
        nextBeat = Math.max(nextBeat + 1, Math.ceil(b));
        continue;
      }
      if (remainingMs > lookaheadMs) break;
      scheduleBeat(nextBeat, remainingMs);
      nextBeat += 1;
    }
  }

  function startScheduler() {
    stopScheduler();
    schedulerTick();
    schedulerTimer = setInterval(schedulerTick, tickMs);
  }

  function stopScheduler() {
    if (schedulerTimer !== null) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    for (const t of pendingTimers) clearTimeout(t);
    pendingTimers.clear();
  }

  /* ------------------------------------------------------- transport control */

  function play() {
    if (disposed) return;
    if (mode === 'webaudio' && (!ctx || ctx.state !== 'running')) {
      ensureContext();
      if (!ctx || ctx.state !== 'running') {
        switchToFallback('context-blocked');
      }
    }
    if (state === 'playing') return;
    const fromBeat = frozenBeat;
    state = 'playing';
    anchorBeat = 0;
    anchorPerfMs = monoNow() - fromBeat * beatMs;
    if (mode === 'webaudio' && ctx) {
      anchorCtxTime = ctx.currentTime - fromBeat * secondsPerBeat;
    }
    nextBeat = fromBeat <= 0 ? 0 : Math.floor(fromBeat) + 1;
    startScheduler();
    emitTransport('play', { fromBeat });
  }

  function pause() {
    if (state !== 'playing') return;
    frozenBeat = computeBeat();
    state = 'paused';
    stopScheduler();
    emitTransport('pause', { atBeat: frozenBeat });
  }

  function stop() {
    const was = state;
    state = 'idle';
    frozenBeat = 0;
    stopScheduler();
    nextBeat = 0;
    if (was !== 'idle') emitTransport('stop', { atBeat: 0 });
  }

  function seek(beat) {
    if (!Number.isFinite(beat)) return;
    const b = Math.max(0, beat);
    if (state === 'playing') {
      anchorBeat = 0;
      anchorPerfMs = monoNow() - b * beatMs;
      if (mode === 'webaudio' && ctx) {
        anchorCtxTime = ctx.currentTime - b * secondsPerBeat;
      }
      nextBeat = Math.floor(b) + 1;
      stopScheduler();
      startScheduler();
    } else {
      frozenBeat = b;
      nextBeat = Math.floor(b) + 1;
    }
    emitTransport('seek', { atBeat: b });
  }

  /* ------------------------------------------------------------- fallback */

  function switchToFallback(reason) {
    if (mode === 'fallback' && !ctx) {
      fallbackReason = reason || fallbackReason;
      return;
    }
    const preserved = computeBeat();
    stopScheduler();
    teardownGraph();
    mode = 'fallback';
    fallbackReason = reason || 'audio blocked';
    if (state === 'playing') {
      anchorBeat = 0;
      anchorPerfMs = monoNow() - preserved * beatMs;
    } else {
      frozenBeat = preserved;
    }
    emitTransport('mode', { fallbackReason });
  }

  async function resume() {
    if (disposed) return mode;
    if (mode === 'fallback') return mode;
    const c = ensureContext();
    if (!c) return mode;
    if (c.state === 'running') return mode;
    try {
      await c.resume();
    } catch (err) {
      switchToFallback(`resume-failed: ${err?.message || err}`);
      return mode;
    }
    if (c.state !== 'running') {
      switchToFallback(`context-state-${c.state}`);
    }
    return mode;
  }

  /* ---------------------------------------------------------------- meters */

  function analyser(bus = 'music', fftSize = 256) {
    if (mode !== 'webaudio' || !ctx || !buses) return null;
    if (!BUS_NAMES.includes(bus)) return null;
    let node = analysers.get(bus);
    if (!node) {
      node = ctx.createAnalyser();
      node.fftSize = Math.max(32, Math.min(32768, fftSize | 0));
      node.smoothingTimeConstant = 0.78;
      try { buses[bus].connect(node); } catch { return null; }
      analysers.set(bus, node);
      analyserBuffers.set(bus, new Float32Array(node.fftSize));
    }
    return node;
  }

  /** RMS + peak of a bus, 0..1-ish. Returns zeros in fallback mode. */
  function readLevel(bus = 'music') {
    const node = analyser(bus);
    if (!node) return { rms: 0, peak: 0 };
    const buf = analyserBuffers.get(bus);
    try {
      node.getFloatTimeDomainData(buf);
    } catch {
      return { rms: 0, peak: 0 };
    }
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    return { rms: Math.sqrt(sum / buf.length), peak };
  }

  /* ---------------------------------------------------------- public surface */

  function onBeat(cb) {
    if (typeof cb !== 'function') return () => {};
    beatCallbacks.add(cb);
    return () => beatCallbacks.delete(cb);
  }

  function onTransport(cb) {
    if (typeof cb !== 'function') return () => {};
    transportCallbacks.add(cb);
    return () => transportCallbacks.delete(cb);
  }

  function setMuted(value) {
    muted = Boolean(value);
    applyGain(master?.gain, muted ? 0 : masterLevel, 0.04);
    return muted;
  }

  function setVolume(bus, value) {
    if (bus === 'master') {
      masterLevel = clamp01(value);
      applyGain(master?.gain, muted ? 0 : masterLevel, 0.05);
      return masterLevel;
    }
    if (!BUS_NAMES.includes(bus)) return null;
    busLevels[bus] = clamp01(value);
    if (buses?.[bus]) applyGain(buses[bus].gain, busLevels[bus], 0.05);
    return busLevels[bus];
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopScheduler();
    beatCallbacks.clear();
    transportCallbacks.clear();
    teardownGraph();
    state = 'idle';
    frozenBeat = 0;
  }

  if (!startOnGesture && mode === 'webaudio') {
    // Best effort only; browsers normally still require a gesture.
    resume().catch(() => {});
  }

  return {
    get mode() { return mode; },
    get fallbackReason() { return fallbackReason; },
    get bpm() { return bpm; },
    get beatMs() { return beatMs; },
    get secondsPerBeat() { return secondsPerBeat; },
    get ctx() { return ctx; },
    get buses() { return buses; },
    get state() { return state; },
    get muted() { return muted; },
    get masterLevel() { return masterLevel; },
    get levels() { return { ...busLevels, master: masterLevel }; },
    get lookaheadMs() { return lookaheadMs; },
    resume,
    play,
    pause,
    stop,
    seek,
    now,
    timeAtBeat,
    beatToPerfMs,
    isPlaying: () => state === 'playing',
    onBeat,
    onTransport,
    setMuted,
    setVolume,
    analyser,
    readLevel,
    dispose,
  };
}

export default createAudioEngine;
