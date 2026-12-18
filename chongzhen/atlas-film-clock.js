/* Media time is authoritative. Only a deliberately scoreless preview uses a
   monotonic anchor. Offline capture calls drawFrame while paused, in any order.
   Rendering must be a pure function of absolute ms, not previous frames. */
(function (host) {
  'use strict';
  function frameTime(index, fps, durationMs) {
    if (!Number.isSafeInteger(index) || index < 0 || !(fps > 0 && Number.isFinite(fps)) ||
        !(durationMs > 0 && Number.isFinite(durationMs))) throw new RangeError('Invalid frame');
    const ms = index * 1000 / fps;
    if (ms >= durationMs) throw new RangeError('Frame outside act');
    return ms;
  }
  function create({ durationMs, audioSrc, audio: supplied, onFrame, onState = () => {},
                    reducedMotion = false, now = () => host.performance.now(),
                    request = fn => host.requestAnimationFrame(fn),
                    cancel = id => host.cancelAnimationFrame(id) }) {
    if (!(durationMs > 0 && Number.isFinite(durationMs))) throw new RangeError('Invalid duration');
    if (typeof onFrame !== 'function') throw new TypeError('Missing onFrame');
    const audio = supplied || (audioSrc ? new host.Audio(audioSrc) : null);
    let ms = 0, anchor = 0, raf = null, generation = 0, active = false, disposed = false;
    let status = 'paused', error = null;
    const options = () => Object.freeze({ reducedMotion: !!reducedMotion });
    const getState = () => Object.freeze({ ms, status, error, silent: !audio, playing: active });
    function report(next, cause = null) {
      if (disposed) return;
      status = next;
      error = cause;
      onState(active, getState());
    }
    function paint(t) {
      ms = Math.min(durationMs, Math.max(0, t));
      onFrame(ms, options());
    }
    function unschedule() {
      if (raf !== null) cancel(raf);
      raf = null;
    }
    function stop(reason, cause = null) {
      active = false;
      ++generation;
      unschedule();
      if (audio) audio.pause();
      report(reason, cause);
    }
    function current() {
      return audio ? audio.currentTime * 1000 : now() - anchor;
    }
    function sync() {
      if (disposed || !active) return;
      const t = current();
      if (!Number.isFinite(t)) return stop('error', new Error('Invalid media time'));
      paint(t);
      if (ms === durationMs) stop('ended');
    }
    function tick() {
      raf = null;
      sync();
      if (active && status === 'playing') schedule();
    }
    function schedule() {
      if (raf === null && active) raf = request(tick);
    }
    function resume() {
      if (!active || disposed || (audio && audio.paused)) return;
      if (status !== 'playing') report('playing');
      schedule();
    }
    function seek(t) {
      if (disposed) return;
      if (!Number.isFinite(t)) throw new TypeError('Invalid seek');
      const target = Math.max(0, Math.min(t, durationMs));
      if (audio) {
        try { audio.currentTime = target / 1000; }
        catch (cause) { return stop('error', cause); }
      } else anchor = now() - target;
      paint(target);
      if (target === durationMs) stop('ended');
      else if (!active) report('paused');
    }
    async function play() {
      if (disposed) return false;
      if (active) return status === 'playing';
      if (ms === durationMs) seek(0);
      if (audio && audio.error) { stop('error', audio.error); return false; }
      if (audio && Number.isFinite(audio.duration) && ms >= audio.duration * 1000) {
        stop('partial'); return false;
      }
      const ticket = ++generation;
      active = true;
      if (!audio) {
        anchor = now() - ms;
        resume();
        return true;
      }
      report('loading');
      try {
        await audio.play();
      } catch (cause) {
        if (ticket === generation) stop(cause.name === 'NotAllowedError' ? 'blocked' : 'error', cause);
        return false;
      }
      if (ticket !== generation) return false;
      resume();
      return true;
    }
    function pause() {
      if (disposed || !active) return;
      sync();
      if (active) stop('paused');
    }
    const events = {
      playing: resume,
      waiting() {
        if (!active) return;
        unschedule();
        report('waiting');
      },
      ended() {
        if (!active || !audio.ended) return;
        sync();
        if (active) stop('partial');
      },
      pause() {
        if (active && audio.paused && !audio.ended) pause();
      },
      timeupdate() { if (active && !audio.seeking) sync(); },
      error() { if (!disposed) stop('error', audio.error); }
    };
    if (audio) for (const [name, fn] of Object.entries(events)) audio.addEventListener(name, fn);
    function destroy() {
      if (disposed) return;
      disposed = true;
      if (audio) for (const [name, fn] of Object.entries(events)) audio.removeEventListener(name, fn);
      stop('paused');
      if (audio && !supplied) { audio.removeAttribute('src'); audio.load(); }
    }
    function drawFrame(index, fps) {
      if (active || disposed) throw new Error('Capture requires a paused clock');
      return onFrame(frameTime(index, fps, durationMs), options());
    }
    function setReducedMotion(value) {
      if (disposed) return;
      reducedMotion = !!value;
      paint(ms);
    }
    return Object.freeze({ play, pause, seek, destroy, getState, drawFrame, setReducedMotion });
  }
  const api = Object.freeze({ create, frameTime });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasFilmClock = api;
})(globalThis);
