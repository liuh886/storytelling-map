/* One scene, one clock. The presenter (never this clock) picks the next scene.
   Beats are JSON records in narrative order. Explicit atMs is authoritative;
   omitted offsets use the preceding durationMs or a 3 s default. The last
   cue is a hold. Motion within a cue may sample elapsedMs() from the renderer.
   The adapter owns visibility, exploration, dialog and rendering policy. */
(function (host) {
  'use strict';
  function freeze(value) {
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) freeze(item);
      Object.freeze(value);
    }
    return value;
  }
  function validate(sceneId, input) {
    if (typeof sceneId !== 'string' || !sceneId.trim() || !Array.isArray(input) || !input.length) {
      throw new TypeError('Expected scene id and nonempty beats');
    }
    const offsets = [];
    const beats = Array.from(input, (beat, i) => {
      if (!beat || typeof beat !== 'object' || Array.isArray(beat)) {
        throw new TypeError('Invalid beat at index ' + i);
      }
      const {atMs, durationMs} = beat;
      if (durationMs !== undefined && (!Number.isSafeInteger(durationMs) || durationMs < 0)) {
        throw new RangeError('Invalid durationMs at index ' + i);
      }
      const previous = offsets[i - 1];
      const at = atMs !== undefined ? atMs :
        i === 0 ? 0 : previous + (input[i - 1].durationMs ?? 3000);
      if (!Number.isSafeInteger(at) || (i === 0 ? at !== 0 : at <= previous || at - previous > 2147483647)) {
        throw new RangeError('Expected first atMs = 0 and increasing cue times at index ' + i);
      }
      offsets.push(at);
      // Never mutate source records or publish a writable reference to a cue.
      return freeze(JSON.parse(JSON.stringify(beat)));
    });
    return {sceneId, beats, offsets};
  }

  function create({onChange = () => {}, reducedMotion = false, clock = host} = {}) {
    const now = () => typeof clock.now === 'function' ? clock.now() : host.performance.now();
    let scene = null, index = -1, playing = false, reduced = !!reducedMotion;
    let timer = null, epoch = 0, started = 0, carried = 0, disposed = false;
    const last = () => !!scene && index === scene.beats.length - 1;
    const interval = () => scene.offsets[index + 1] - scene.offsets[index];
    // Delayed timers cannot skip a cue or expose the next timestamp early.
    const position = () => playing
      ? Math.min(interval(), carried + Math.max(0, now() - started)) : carried;
    const elapsedMs = () => scene ? scene.offsets[index] + position() : 0;
    function view() {
      return Object.freeze({
        sceneId: scene?.sceneId ?? null, index, count: scene?.beats.length ?? 0,
        beat: scene?.beats[index] ?? null,
        played: Object.freeze(scene ? scene.beats.slice(0, index + 1) : []),
        playing, ended:last(), reducedMotion:reduced
      });
    }
    function publish() {
      onChange(view());
      return view(); // The adapter may have paused or replaced the scene in onChange.
    }
    function stop() {
      ++epoch;
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
      carried = position();
      playing = false;
    }
    function arm() {
      if (!scene || reduced || last()) return;
      playing = true;
      started = now();
      const token = ++epoch;
      timer = clock.setTimeout(() => {
        if (token !== epoch) return;
        ++epoch;
        timer = null;
        // Timer granularity may differ from performance.now(). If this task
        // woke early, re-arm the remainder instead of publishing a future cue.
        carried = position();
        playing = false;
        if (carried < interval()) {
          arm();
          return;
        }
        carried = 0;
        ++index;
        arm();
        publish();
      }, Math.ceil(interval() - carried));
    }
    function load(sceneId, beats, {autoplay = false} = {}) {
      if (disposed) throw new Error('Narrative clock destroyed');
      const next = validate(sceneId, beats); // Reject malformed loads atomically.
      stop();
      scene = next;
      index = 0;
      carried = 0;
      if (autoplay) arm();
      return publish();
    }
    function play() {
      if (!scene || playing || reduced || last()) return view();
      arm();
      return publish();
    }
    function pause() {
      if (!playing) return view();
      stop();
      return publish();
    }
    function seek(i) {
      if (!scene) return view();
      if (!Number.isInteger(i) || i < 0 || i >= scene.beats.length) throw new RangeError('Invalid beat index');
      stop();
      index = i;
      carried = 0;
      return publish();
    }
    function step(delta = 1) {
      if (!scene) return view();
      if (!Number.isSafeInteger(delta)) throw new RangeError('Expected integer step');
      const i = Math.max(0, Math.min(index + delta, scene.beats.length - 1));
      return i === index ? pause() : seek(i);
    }
    function replay() {
      if (!scene) return view();
      stop();
      index = 0;
      carried = 0;
      arm();
      return publish();
    }
    function setReducedMotion(value) {
      if (disposed || !!value === reduced) return view();
      reduced = !!value;
      if (reduced) stop();
      return publish(); // Never resume on preference change alone.
    }
    function destroy() {
      stop();
      disposed = true;
      scene = null;
      index = -1;
      carried = 0;
    }
    return Object.freeze({load, play, pause, seek, step, replay, setReducedMotion, view, elapsedMs, destroy});
  }
  const api = Object.freeze({create});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasNarrativeRuntime = api;
})(globalThis);
