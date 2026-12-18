/* One act, absolute milliseconds. Shots partition [0,durationMs); optional
   cues are a single non-overlapping track (silence allowed). At the exact end
   hold the final picture, not the subtitle. No clock, navigation or evidence
   authority here: callers resolve references and supply the playhead. */
(function (host) {
  'use strict';
  function snapshot(value) {
    if (Array.isArray(value)) return Object.freeze(Array.from(value, snapshot));
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v]) => [k, snapshot(v)])));
    }
    if (value === null || Number.isFinite(value) || ['string','boolean'].includes(typeof value)) return value;
    throw new TypeError('Expected JSON data');
  }
  function indexAt(track, timeMs) {
    let lo = 0, hi = track.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (track[mid].atMs <= timeMs) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }
  function create({ durationMs, shots, cues = [] }) {
    if (!Number.isFinite(durationMs) || durationMs <= 0) throw new RangeError('Invalid durationMs');
    if (!Array.isArray(shots) || !shots.length || !Array.isArray(cues)) throw new TypeError('Invalid tracks');
    function prepare(track, isShot) {
      const ids = new Set();
      let previous = -1;
      return Array.from(track, (item, i) => {
        const { id, atMs, endMs, kind } = item;
        if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new TypeError('Invalid or duplicate id');
        ids.add(id);
        if (!Number.isFinite(atMs) || atMs < 0 || atMs >= durationMs || atMs < previous) {
          throw new RangeError('Invalid start or overlapping windows');
        }
        if (isShot) {
          if (!['map','closeup','chapter'].includes(kind)) throw new TypeError('Invalid shot kind');
          if ((!i && atMs !== 0) || atMs === previous) throw new RangeError('Shots must start at zero and increase');
          const stop = i + 1 < track.length ? track[i + 1].atMs : durationMs;
          if (endMs !== undefined && endMs !== stop) throw new RangeError('Shots must be contiguous');
          previous = atMs;
          return snapshot({ ...item, endMs: stop });
        }
        if (!Number.isFinite(endMs) || endMs <= atMs || endMs > durationMs) throw new RangeError('Invalid cue end');
        previous = endMs;
        return snapshot(item);
      });
    }
    const pictures = prepare(shots, true);
    const captions = prepare(cues, false);
    function sample(ms) {
      if (!Number.isFinite(ms)) throw new TypeError('Expected finite playhead');
      const timeMs = Math.min(durationMs, Math.max(0, ms));
      const shotIndex = indexAt(pictures, timeMs);
      const shot = pictures[shotIndex];
      const elapsedMs = timeMs - shot.atMs;
      const cue = captions[indexAt(captions, timeMs)];
      return Object.freeze({
        timeMs, shotIndex, shot, elapsedMs, progress: elapsedMs / (shot.endMs - shot.atMs),
        cue: cue && timeMs < cue.endMs ? cue : null, ended: timeMs === durationMs
      });
    }
    return Object.freeze({ durationMs, sample });
  }
  const api = Object.freeze({ create });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasFilmTimeline = api;
})(globalThis);
