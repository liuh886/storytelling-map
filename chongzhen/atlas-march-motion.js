// Planar map coordinates in a stable world projection, never screen pixels.
// The caller owns route provenance, visibility windows and the clock. Sample
// first, then apply the camera; pan/zoom/rotation must not resample distance.
(function (host) {
  'use strict';

  function create(route, { startMs = 0, durationMs } = {}) {
    const endMs = startMs + durationMs;
    if (!Number.isFinite(startMs) || !Number.isFinite(durationMs) ||
        !Number.isFinite(endMs) || endMs <= startMs) {
      throw new RangeError('Expected a finite start and positive duration');
    }
    if (!Array.isArray(route)) throw new TypeError('Expected a route in planar map coordinates');
    const points = [];
    const distances = [];
    let length = 0;
    for (const point of route) {
      if (!Array.isArray(point) || point.length !== 2 ||
          !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
        throw new TypeError('Expected finite [x, y] pairs');
      }
      const [x, y] = point;
      const last = points[points.length - 1];
      if (last) {
        const step = Math.hypot(x - last[0], y - last[1]);
        if (!step) continue;
        if (!Number.isFinite(length + step) || length + step <= length) {
          throw new RangeError('Unrepresentable projected distance');
        }
        length += step;
      }
      points.push(Object.freeze([x, y]));
      distances.push(length);
    }
    if (!length) throw new RangeError('Expected at least two distinct points');
    Object.freeze(points);

    const frame = (phase, progress, head, trail) =>
      Object.freeze({ phase, progress, head, trail: Object.freeze(trail) });
    const hidden = frame('hidden', 0, null, []);
    const still = frame('still', 0, points[0], [points[0]]);
    const held = frame('hold', 1, points[points.length - 1], points);

    function sample(timeMs, { reducedMotion = false } = {}) {
      if (!Number.isFinite(timeMs)) throw new TypeError('Expected finite timeMs');
      if (timeMs < startMs) return hidden;
      if (timeMs >= endMs) return held;
      // Static presentation holds the starting state, not the future trail.
      if (reducedMotion) return still;

      // Ease once over the entire route, never at intermediate vertices.
      const t = Math.min(1, (timeMs - startMs) / durationMs);
      const progress = t * t * (3 - 2 * t);
      const distance = length * progress;
      let low = 0, high = points.length - 1;
      while (high - low > 1) {
        const mid = Math.floor((high + low) / 2);
        if (distances[mid] <= distance) low = mid;
        else high = mid;
      }
      const a = points[low], b = points[high];
      const trail = points.slice(0, low + 1);
      if (distance > distances[low]) {
        const f = (distance - distances[low]) / (distances[high] - distances[low]);
        trail.push(Object.freeze([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]));
      }
      return frame('moving', progress, trail[trail.length - 1], trail);
    }
    return Object.freeze({ sample });
  }

  const api = Object.freeze({ create });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasMarchMotion = api;
})(globalThis);
