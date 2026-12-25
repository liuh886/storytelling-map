import { hexToRgb, relativeLuminance } from '../ui.js';
import { isVisibleOnGlobe } from '../projections.js';

/*
 * Animated flow particles along LineString / MultiLineString features.
 *
 * The underlying recipe renders the static arcs/streamlines; this overlay adds
 * tapered glowing comet trails rendered on a shared HiDPI Canvas2D overlay so
 * animation incurs zero per-frame MapLibre source.setData() or worker churn.
 * With prefers-reduced-motion the layer freezes cleanly at the current clock
 * (default t = 0) for deterministic QA/export screenshots.
 */
const DEFAULTS = Object.freeze({
  particles: 3,
  trail: 4,
  speed: 13,
  trailGap: 2.4,
  size: 2.6,
  opacity: 0.95,
});

const TRAIL_SEGMENTS = 22;
const MAX_DPR = 2;
const VIEWPORT_PAD = 48;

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
    let dx = lon2 - lon1;
    if (dx > 180) dx -= 360;
    else if (dx < -180) dx += 360;
    const cos = Math.cos(((lat1 + lat2) * Math.PI) / 360);
    length += Math.hypot(dx * cos, lat2 - lat1);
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
  const segments = measured.segments;
  if (!segments.length) return null;
  const clamped = Math.max(0, Math.min(measured.total, distance));
  let sLo = 0;
  let sHi = segments.length - 1;
  while (sLo < sHi) {
    const mid = (sLo + sHi) >> 1;
    const candidate = segments[mid];
    if (clamped <= candidate.start + candidate.length + 1e-9) sHi = mid;
    else sLo = mid + 1;
  }
  const segment = segments[sLo];
  const local = Math.max(0, Math.min(segment.length, clamped - segment.start));
  const cum = segment.cum;
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < local) lo = mid + 1;
    else hi = mid;
  }
  const index = lo;
  const span = cum[index] - cum[index - 1] || 1e-9;
  const fraction = Math.max(0, Math.min(1, (local - cum[index - 1]) / span));
  const a = segment.coords[index - 1];
  const b = segment.coords[index];
  let dx = b[0] - a[0];
  if (dx > 180) dx -= 360;
  else if (dx < -180) dx += 360;
  let lon = a[0] + dx * fraction;
  if (lon > 180) lon -= 360;
  else if (lon < -180) lon += 360;
  return [lon, a[1] + (b[1] - a[1]) * fraction];
}

export function sampleCometTrail(measured, headDist, tailSpan, segments = TRAIL_SEGMENTS) {
  const samples = [];
  if (!measured?.segments?.length) return samples;
  const steps = tailSpan > 0 ? Math.max(1, Math.round(segments)) : 0;
  for (let s = 0; s <= steps; s += 1) {
    const u = steps === 0 ? 0 : s / steps;
    const distance = headDist - u * tailSpan;
    if (distance < 0) break;
    const coord = pointAtDistance(measured, distance);
    if (!coord) continue;
    samples.push({ coord, u });
  }
  return samples;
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

const groupStyleCache = new WeakMap();

function groupStyle(layer) {
  const render = layer?.render;
  if (render && groupStyleCache.has(render)) return groupStyleCache.get(render);
  const groups = Array.isArray(render?.groups) ? render.groups : [];
  const byKey = new Map();
  for (const group of groups) byKey.set(String(group.key), group);
  const fallback = groups[0] || groups.find((group) => group.key == null) || {};
  const resolved = { byKey, fallback };
  if (render) groupStyleCache.set(render, resolved);
  return resolved;
}

export function buildFlowFeatures(layer, arcs, time, animation = {}, styleLookup = null) {
  const cfg = { ...DEFAULTS, ...animation };
  const { byKey, fallback } = styleLookup || groupStyle(layer);
  const particles = Math.max(1, Math.round(cfg.particles));
  const trail = Math.max(0, Math.round(cfg.trail));
  const features = [];
  for (const arc of arcs) {
    const style = byKey.get(arc.category) || fallback;
    const color = style.color || '#7dd3fc';
    const width = Number(style.width) || 1.5;
    const baseSize = cfg.size * (0.78 + Math.min(1.25, width / 4) * 0.42);
    const total = arc.measured.total;
    for (let p = 0; p < particles; p += 1) {
      const rawPhase = (time * cfg.speed) / total + p / particles + arc.seed;
      const phase = ((rawPhase % 1) + 1) % 1;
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

function isDarkTheme(tokens) {
  const surface = tokens?.surface || tokens?.bg;
  if (surface && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(surface).trim())) {
    return relativeLuminance(surface) < 0.25;
  }
  return typeof document !== 'undefined' && document.documentElement?.dataset?.themeMode === 'dark';
}

function isReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const canvasHosts = new WeakMap();

function getFlowCanvasHost(map) {
  let host = canvasHosts.get(map);
  if (host) return host;
  const container = typeof map.getContainer === 'function' ? map.getContainer() : null;
  if (!container || typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.className = 'atlas-flow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '1';
  const labelsHost = container.querySelector('.atlas-cluster-labels');
  if (labelsHost) container.insertBefore(canvas, labelsHost);
  else container.appendChild(canvas);

  const ctx2d = canvas.getContext('2d');
  const controllers = new Set();
  let width = 0;
  let height = 0;
  let dpr = 1;
  let raf = 0;
  let lastFrame = 0;
  let moveScheduled = false;
  let destroyed = false;

  function syncSize() {
    if (destroyed) return;
    const rect = container.getBoundingClientRect();
    const nextWidth = Math.max(0, Math.round(rect.width || container.clientWidth || 0));
    const nextHeight = Math.max(0, Math.round(rect.height || container.clientHeight || 0));
    const nextDpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, MAX_DPR);
    if (nextWidth === width && nextHeight === height && nextDpr === dpr) return;
    width = nextWidth;
    height = nextHeight;
    dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    render();
  }

  function render() {
    if (destroyed || !ctx2d) return;
    if (width <= 0 || height <= 0) return;
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.globalCompositeOperation = 'source-over';
    ctx2d.clearRect(0, 0, width, height);
    for (const entry of controllers) {
      if (entry.isPaintable ? entry.isPaintable() : entry.isActive()) entry.paint(ctx2d, width, height);
    }
    ctx2d.globalCompositeOperation = 'source-over';
  }

  function hasAnimating() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (isReducedMotion()) return false;
    for (const entry of controllers) {
      if (entry.isActive()) return true;
    }
    return false;
  }

  function tick(now) {
    raf = 0;
    if (destroyed || !hasAnimating()) return;
    const elapsed = (now - lastFrame) / 1000;
    if (elapsed >= 0.016) {
      lastFrame = now;
      const dt = Math.min(Math.max(elapsed, 0), 0.1);
      for (const entry of controllers) {
        if (entry.isActive()) entry.advance(dt);
      }
      render();
    }
    raf = requestAnimationFrame(tick);
  }

  function ensureLoop() {
    if (destroyed) return;
    if (!hasAnimating()) {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      render();
      return;
    }
    if (!raf) {
      lastFrame = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }

  function scheduleMoveRender() {
    if (destroyed || moveScheduled) return;
    moveScheduled = true;
    requestAnimationFrame(() => {
      moveScheduled = false;
      render();
    });
  }

  const onVisibilityChange = () => ensureLoop();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSize) : null;
  if (resizeObserver) resizeObserver.observe(container);
  map.on?.('move', scheduleMoveRender);
  map.on?.('resize', syncSize);
  syncSize();

  host = {
    register(entry) {
      controllers.add(entry);
      ensureLoop();
    },
    unregister(entry) {
      controllers.delete(entry);
      if (!controllers.size) {
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        resizeObserver?.disconnect();
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
        map.off?.('move', scheduleMoveRender);
        map.off?.('resize', syncSize);
        canvas.remove();
        canvasHosts.delete(map);
      } else {
        render();
      }
    },
    render,
    ensureLoop,
  };
  canvasHosts.set(map, host);
  return host;
}

export function createFlowController(map, layer, ctx, getTokens = null) {
  const config = layer.animation || {};
  const layerId = layer.id;
  const sourceId = `atlas-src-flow-${layerId}`;
  const glowLayerId = `atlas-flow-glow-${layerId}`;
  const dotLayerId = `atlas-flow-dot-${layerId}`;
  let arcs = prepareFlowArcs(layer);
  let cachedStyleRender = null;
  let cachedStyle = null;
  let desiredVisible = false;
  let destroyed = false;
  let clock = 0;
  const rgbCache = new Map();

  const resolveTokens = () => (typeof getTokens === 'function' ? getTokens() : ctx?.getTokens?.()) || {};
  const currentStyleLookup = () => {
    if (layer?.render !== cachedStyleRender || !cachedStyle) {
      cachedStyleRender = layer?.render || null;
      cachedStyle = groupStyle(layer);
    }
    return cachedStyle;
  };
  const rgbOf = (color) => {
    let rgb = rgbCache.get(color);
    if (!rgb) {
      const [r, g, b] = hexToRgb(color);
      rgb = [r, g, b];
      rgbCache.set(color, rgb);
    }
    return rgb;
  };

  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  }
  const source = map.getSource(sourceId);
  const hadOwnGetData = source && Object.hasOwn(source, 'getData');
  const origGetDataDesc = source && hadOwnGetData ? Object.getOwnPropertyDescriptor(source, 'getData') : null;
  if (source && typeof source === 'object') {
    Object.defineProperty(source, 'getData', {
      configurable: true,
      writable: true,
      value: () => Promise.resolve(
        arcs.length
          ? buildFlowFeatures(layer, arcs, clock, config, currentStyleLookup())
          : { type: 'FeatureCollection', features: [] }
      ),
    });
  }

  // Keep lightweight zero-opacity placeholder layers registered so visibility toggles
  // and inspection probes remain compatible while Canvas2D renders the comet trails.
  map.addLayer({
    id: glowLayerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['coalesce', ['get', '__flowGlow'], 1],
      'circle-color': ['coalesce', ['get', '__flowColor'], '#7dd3fc'],
      'circle-opacity': 0,
      'circle-pitch-alignment': 'viewport',
    },
  });
  map.addLayer({
    id: dotLayerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['coalesce', ['get', '__flowRadius'], 1],
      'circle-color': ['coalesce', ['get', '__flowColor'], '#7dd3fc'],
      'circle-opacity': 0,
      'circle-stroke-opacity': 0,
      'circle-pitch-alignment': 'viewport',
    },
  });
  ctx.addBinding(layerId, glowLayerId);
  ctx.addBinding(layerId, dotLayerId);

  function paintComets(ctx2d, width, height) {
    if (!arcs.length) return;
    const cfg = { ...DEFAULTS, ...config };
    const { byKey, fallback } = currentStyleLookup();
    const tokens = resolveTokens();
    const dark = isDarkTheme(tokens);
    const particles = Math.max(1, Math.round(cfg.particles));
    const trailSteps = Math.max(0, Math.round(cfg.trail));
    const maxScreenJump = Math.max(width * 0.35, 220);
    const maxScreenJumpSq = maxScreenJump * maxScreenJump;

    ctx2d.lineCap = 'round';
    ctx2d.lineJoin = 'round';
    ctx2d.globalCompositeOperation = dark ? 'lighter' : 'source-over';

    for (let a = 0; a < arcs.length; a += 1) {
      const arc = arcs[a];
      const style = byKey.get(arc.category) || fallback;
      const color = style.color || '#7dd3fc';
      const [baseR, baseG, baseB] = rgbOf(color);
      const r = dark ? baseR : Math.round(baseR * 0.78);
      const g = dark ? baseG : Math.round(baseG * 0.78);
      const b = dark ? baseB : Math.round(baseB * 0.78);
      const lineWidthBase = Number(style.width) || 1.5;
      const headRadius = cfg.size * (0.78 + Math.min(1.25, lineWidthBase / 4) * 0.42);
      const total = arc.measured.total;
      const tailSpan = trailSteps > 0
        ? Math.min(total * 0.35, Math.max(trailSteps * cfg.trailGap * 1.45, cfg.trailGap * 1.5))
        : 0;

      for (let p = 0; p < particles; p += 1) {
        const rawPhase = (clock * cfg.speed) / total + p / particles + arc.seed;
        const phase = ((rawPhase % 1) + 1) % 1;
        const headDist = phase * total;
        const samples = sampleCometTrail(arc.measured, headDist, tailSpan, TRAIL_SEGMENTS);
        if (!samples.length) continue;

        const projected = new Array(samples.length);
        for (let i = 0; i < samples.length; i += 1) {
          const [lon, lat] = samples[i].coord;
          if (!isVisibleOnGlobe(map, lon, lat)) {
            projected[i] = null;
            continue;
          }
          const pt = map.project([lon, lat]);
          if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
            projected[i] = null;
            continue;
          }
          projected[i] = { x: pt.x, y: pt.y, lon, u: samples[i].u };
        }

        // Draw tail from back to front so the glowing head sits crisp on top.
        for (let i = projected.length - 1; i >= 1; i -= 1) {
          const curr = projected[i];
          const prev = projected[i - 1];
          if (!curr || !prev) continue;
          if (Math.abs(curr.lon - prev.lon) > 180) continue;
          const dx = curr.x - prev.x;
          const dy = curr.y - prev.y;
          if (dx * dx + dy * dy > maxScreenJumpSq) continue;
          if (
            (curr.x < -VIEWPORT_PAD && prev.x < -VIEWPORT_PAD) ||
            (curr.x > width + VIEWPORT_PAD && prev.x > width + VIEWPORT_PAD) ||
            (curr.y < -VIEWPORT_PAD && prev.y < -VIEWPORT_PAD) ||
            (curr.y > height + VIEWPORT_PAD && prev.y > height + VIEWPORT_PAD)
          ) {
            continue;
          }
          const u = (curr.u + prev.u) * 0.5;
          const fade = dark ? (1 - u) * (1 - u) : Math.pow(1 - u, 1.55);
          const alpha = cfg.opacity * (dark ? 0.72 : 0.82) * fade;
          if (alpha <= 0.01) continue;
          ctx2d.strokeStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
          ctx2d.lineWidth = Math.max(dark ? 0.5 : 0.6, headRadius * (dark ? 1.45 : 1.42) * (1 - u * 0.84));
          ctx2d.beginPath();
          ctx2d.moveTo(curr.x, curr.y);
          ctx2d.lineTo(prev.x, prev.y);
          ctx2d.stroke();
        }

        const head = projected[0];
        if (!head) continue;
        if (
          head.x < -VIEWPORT_PAD || head.x > width + VIEWPORT_PAD ||
          head.y < -VIEWPORT_PAD || head.y > height + VIEWPORT_PAD
        ) {
          continue;
        }
        const glowRadius = headRadius * (dark ? 3.8 : 3.0);
        const grad = ctx2d.createRadialGradient(head.x, head.y, 0, head.x, head.y, glowRadius);
        if (dark) {
          grad.addColorStop(0, `rgba(255,255,255,${(cfg.opacity * 0.92).toFixed(3)})`);
          grad.addColorStop(0.28, `rgba(${baseR},${baseG},${baseB},${(cfg.opacity * 0.72).toFixed(3)})`);
          grad.addColorStop(0.62, `rgba(${baseR},${baseG},${baseB},${(cfg.opacity * 0.22).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${baseR},${baseG},${baseB},0)`);
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.arc(head.x, head.y, glowRadius, 0, Math.PI * 2);
          ctx2d.fill();

          ctx2d.fillStyle = `rgba(255,255,255,${(cfg.opacity * 0.9).toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.arc(head.x, head.y, Math.max(0.9, headRadius * 0.62), 0, Math.PI * 2);
          ctx2d.fill();
        } else {
          grad.addColorStop(0, `rgba(255,255,255,${(cfg.opacity * 0.85).toFixed(3)})`);
          grad.addColorStop(0.45, `rgba(${baseR},${baseG},${baseB},${(cfg.opacity * 0.34).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${baseR},${baseG},${baseB},0)`);
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.arc(head.x, head.y, glowRadius, 0, Math.PI * 2);
          ctx2d.fill();

          ctx2d.fillStyle = `rgba(${r},${g},${b},${cfg.opacity.toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.arc(head.x, head.y, Math.max(1.2, headRadius * 0.82), 0, Math.PI * 2);
          ctx2d.fill();

          ctx2d.fillStyle = `rgba(255,255,255,${(cfg.opacity * 0.85).toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.arc(head.x, head.y, Math.max(0.6, headRadius * 0.34), 0, Math.PI * 2);
          ctx2d.fill();
        }
      }
    }
  }

  const host = getFlowCanvasHost(map);
  const hostEntry = {
    isActive: () => !destroyed && desiredVisible && arcs.length > 0,
    isPaintable: () => !destroyed && desiredVisible && arcs.length > 0 && !layer.windyManaged,
    advance(dt) {
      clock += dt;
    },
    paint: paintComets,
  };
  host?.register(hostEntry);

  return {
    layerId,
    rebuild() {
      arcs = prepareFlowArcs(layer);
      cachedStyleRender = null;
      cachedStyle = null;
      host?.ensureLoop();
    },
    redraw() {
      if (destroyed) return;
      cachedStyleRender = null;
      cachedStyle = null;
      host?.render();
    },
    setTime(t) {
      if (destroyed) return;
      const next = Number(t);
      clock = Number.isFinite(next) ? next : 0;
      host?.render();
    },
    setVisible(visible) {
      desiredVisible = Boolean(visible);
      host?.ensureLoop();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      host?.unregister(hostEntry);
      if (source && typeof source === 'object') {
        if (origGetDataDesc) Object.defineProperty(source, 'getData', origGetDataDesc);
        else delete source.getData;
      }
    },
  };
}
