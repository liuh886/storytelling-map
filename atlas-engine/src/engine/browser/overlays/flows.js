/*
 * Animated flow particles along LineString / MultiLineString features.
 *
 * The underlying recipe renders the static arcs/streamlines; this overlay adds
 * small moving comet-like particles along each path so direction is readable
 * without external animation libraries. Paths are pre-measured once, and each
 * frame updates a compact GeoJSON source (~a few hundred points). With
 * prefers-reduced-motion the layer renders a deterministic static frame at
 * t = 0 for QA/export screenshots.
 */
const DEFAULTS = Object.freeze({
  particles: 3,
  trail: 4,
  speed: 13,
  trailGap: 2.4,
  size: 2.6,
  opacity: 0.95,
});

function geometryLines(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

function measureSegment(coords) {
  const cum = [0];
  let length = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    const cos = Math.cos(((lat1 + lat2) * Math.PI) / 360);
    length += Math.hypot((lon2 - lon1) * cos, lat2 - lat1);
    cum.push(length);
  }
  return { coords, cum, length };
}

export function measureGeometry(geometry) {
  const segments = [];
  let total = 0;
  for (const coords of geometryLines(geometry)) {
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const segment = measureSegment(coords);
    if (segment.length <= 1e-6) continue;
    segment.start = total;
    total += segment.length;
    segments.push(segment);
  }
  return { segments, total };
}

function pointAtDistance(measured, distance) {
  if (!measured.segments.length) return null;
  const clamped = Math.max(0, Math.min(measured.total, distance));
  let segment = measured.segments[measured.segments.length - 1];
  for (const candidate of measured.segments) {
    if (clamped <= candidate.start + candidate.length + 1e-9) {
      segment = candidate;
      break;
    }
  }
  const local = Math.max(0, Math.min(segment.length, clamped - segment.start));
  let index = 1;
  while (index < segment.cum.length - 1 && segment.cum[index] < local) index += 1;
  const span = segment.cum[index] - segment.cum[index - 1] || 1e-9;
  const fraction = Math.max(0, Math.min(1, (local - segment.cum[index - 1]) / span));
  const a = segment.coords[index - 1];
  const b = segment.coords[index];
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
}

export function prepareFlowArcs(layer) {
  const features = layer?.data?.features || [];
  const arcs = [];
  features.forEach((feature, index) => {
    const measured = measureGeometry(feature?.geometry);
    if (!measured.segments.length) return;
    const props = feature.properties || {};
    arcs.push({
      index,
      measured,
      category: String(props.__atlas_cat ?? props.flow_class ?? ''),
      seed: (index * 0.3819660112501051) % 1,
    });
  });
  return arcs;
}

function groupStyle(layer) {
  const groups = Array.isArray(layer?.render?.groups) ? layer.render.groups : [];
  const byKey = new Map();
  for (const group of groups) byKey.set(String(group.key), group);
  const fallback = groups[0] || groups.find((group) => group.key == null) || {};
  return { byKey, fallback };
}

export function buildFlowFeatures(layer, arcs, time, animation = {}) {
  const cfg = { ...DEFAULTS, ...animation };
  const { byKey, fallback } = groupStyle(layer);
  const features = [];
  for (const arc of arcs) {
    const style = byKey.get(arc.category) || fallback;
    const color = style.color || '#7dd3fc';
    const width = Number(style.width) || 1.5;
    const baseSize = cfg.size * (0.78 + Math.min(1.25, width / 4) * 0.42);
    const particles = Math.max(1, Math.round(cfg.particles));
    const trail = Math.max(0, Math.round(cfg.trail));
    const total = arc.measured.total;
    for (let p = 0; p < particles; p += 1) {
      const phase = (((time * cfg.speed) / total) + p / particles + arc.seed) % 1;
      const headDist = phase * total;
      const points = [{ distance: headDist, level: 0 }];
      for (let t = 1; t <= trail; t += 1) {
        const tailDistance = headDist - t * cfg.trailGap;
        if (tailDistance < 0) continue;
        points.push({ distance: tailDistance, level: t });
      }
      for (const { distance, level } of points) {
        const coord = pointAtDistance(arc.measured, distance);
        if (!coord) continue;
        const falloff = level === 0 ? 1 : Math.max(0, 1 - level / (trail + 1));
        const radius = level === 0 ? baseSize : baseSize * (0.38 + 0.52 * falloff);
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: coord },
          properties: {
            __flowColor: color,
            __flowRadius: Number(radius.toFixed(3)),
            __flowGlow: Number((baseSize * (level === 0 ? 2.5 : 1.7)).toFixed(3)),
            __flowOpacity: Number((cfg.opacity * (level === 0 ? 1 : Math.pow(falloff, 1.65))).toFixed(3)),
            __flowGlowOpacity: Number((cfg.opacity * (level === 0 ? 0.34 : 0.16 * falloff)).toFixed(3)),
          },
        });
      }
    }
  }
  return { type: 'FeatureCollection', features };
}

export function createFlowController(map, layer, ctx) {
  const config = layer.animation || {};
  const layerId = layer.id;
  const sourceId = `atlas-src-flow-${layerId}`;
  const glowLayerId = `atlas-flow-glow-${layerId}`;
  const dotLayerId = `atlas-flow-dot-${layerId}`;
  let arcs = prepareFlowArcs(layer);
  let running = false;
  let desiredVisible = false;
  let raf = 0;
  let lastFrame = 0;
  let clock = 0;
  const reducedMotion = () => typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  }
  map.addLayer({
    id: glowLayerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['get', '__flowGlow'],
      'circle-color': ['get', '__flowColor'],
      'circle-opacity': ['get', '__flowGlowOpacity'],
      'circle-blur': 0.72,
      'circle-pitch-alignment': 'map',
    },
  });
  map.addLayer({
    id: dotLayerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['get', '__flowRadius'],
      'circle-color': ['get', '__flowColor'],
      'circle-opacity': ['get', '__flowOpacity'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 0.35,
      'circle-stroke-opacity': ['get', '__flowOpacity'],
      'circle-pitch-alignment': 'map',
    },
  });
  ctx.addBinding(layerId, glowLayerId);
  ctx.addBinding(layerId, dotLayerId);

  function draw(time) {
    const source = map.getSource(sourceId);
    if (!source || !arcs.length) return;
    source.setData(buildFlowFeatures(layer, arcs, time, config));
  }

  function frame(now) {
    if (!running) return;
    const elapsed = (now - lastFrame) / 1000;
    lastFrame = now;
    if (elapsed >= 0.028) {
      clock += elapsed;
      draw(clock);
    }
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function start() {
    if (!desiredVisible || !arcs.length) return;
    if (reducedMotion()) {
      stop();
      draw(0);
      return;
    }
    if (running) return;
    running = true;
    lastFrame = performance.now();
    raf = requestAnimationFrame(frame);
  }

  return {
    layerId,
    rebuild() {
      arcs = prepareFlowArcs(layer);
      if (desiredVisible) {
        stop();
        start();
      }
    },
    setVisible(visible) {
      desiredVisible = Boolean(visible);
      if (!desiredVisible) stop();
      else start();
    },
  };
}

