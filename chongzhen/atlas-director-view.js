/* One renderer-neutral view for the currently published narrative beat.
   Only the clock may select a beat. Look up geometry in the matching raw
   scene, never raw summaries, political labels, timelines or evidence cards.
   Use the result as a replacement, not an additive patch (seek/rewind). */
(function (host) {
  'use strict';
  const freeze = value => {
    if (value && typeof value === 'object') {
      for (const v of Object.values(value)) freeze(v);
      Object.freeze(value);
    }
    return value;
  };
  function check(ok, message) {
    if (!ok) throw new TypeError('AtlasDirectorView: ' + message);
  }
  const text = value => typeof value === 'string' && value.trim().length > 0;
  function coordinates(point) {
    check(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite), 'invalid point');
    return [point[0], point[1]];
  }
  function location(item) {
    const [lon, lat] = coordinates([item.lon, item.lat]);
    return {lon, lat};
  }
  const samePoint = (a, b) => a.lon === b.lon && a.lat === b.lat;
  function city(c) {
    check(c.kind === 'city' && text(c.side) && text(c.label), 'invalid city');
    return {kind:'city', ...location(c), side:c.side, label:c.label};
  }
  function project(clockView, scene, {visibleCards = []} = {}) {
    const {sceneId, index, count, beat, playing, reducedMotion} = clockView;
    check(text(sceneId) && sceneId === scene?.id && text(beat?.id), 'unloaded or mismatched scene');
    check(Number.isSafeInteger(index) && Number.isSafeInteger(count) && index >= 0 && index < count,
      'invalid beat index');
    const ended = index === count - 1;
    check(clockView.ended === ended && typeof playing === 'boolean' &&
      typeof reducedMotion === 'boolean' && !(playing && (ended || reducedMotion)), 'invalid clock state');
    const {mode, center, zoom} = beat.camera;
    check(['focus','overview','theater'].includes(mode) && Number.isInteger(zoom) && zoom >= 1 && zoom <= 8,
      'invalid camera');
    const camera = {mode, center:coordinates(center), zoom};
    const cities = beat.cities.map(city);
    const changes = beat.changes.map(edge => {
      const active = cities.find(c => samePoint(c, edge));
      check(active && active.kind === edge.kind && active.label === edge.label && active.side === edge.side,
        'change not in active snapshot');
      return active;
    });
    // Emphasis order is editorial priority. A city already supplies the label
    // at its point; never paint a second, less informative label on top.
    const places = [];
    for (const name of beat.emphasis.places) {
      check(text(name), 'invalid place name');
      const matches = scene.places.filter(p => p.name === name);
      check(matches.length === 1, 'unbound or ambiguous place');
      const place = {name, ...location(matches[0])};
      if (!cities.some(c => samePoint(c, place))) places.push(place);
    }
    const routes = beat.emphasis.routeIndices.map(routeIndex => {
      const route = scene.routes?.[routeIndex];
      check(Number.isInteger(routeIndex) && routeIndex >= 0 && Array.isArray(route?.points) &&
        route.points.length >= 2 && text(route.certainty), 'unbound or uncertain route');
      // No second motion clock. These are schematic points, never a recorded track.
      return {points:route.points.map(coordinates), side:text(route.side) ? route.side : 'neutral',
        certainty:route.certainty};
    });
    // The controller supplies the evidence policy's visible() result. Require
    // both an explicit reference at this beat and authorization in that policy.
    const allowed = new Set(visibleCards.map(card => card.claimId));
    const claimIds = beat.claimIds.filter(id => text(id) && allowed.has(id));
    check(text(beat.caption), 'missing compiled caption');
    const captionWithheld = beat.captionSource === 'claim' && !claimIds.includes(beat.captionClaimId);
    const controls = {
      canPrev:index > 0, canNext:!ended,
      canPlay:!playing && !ended && !reducedMotion, canPause:playing, canReplay:count > 1
    };
    return freeze({
      sceneId, index, count, beatId:beat.id, playing, reducedMotion, ended,
      caption:captionWithheld ? '' : beat.caption, captionWithheld,
      camera, places, cities, changes, routes, claimIds, controls
    });
  }
  const api = Object.freeze({project});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasDirectorView = api;
})(globalThis);
