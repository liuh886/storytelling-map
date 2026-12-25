import { byId, UI_TEXT, uiText, localize, svgNode, relativeLuminance } from '../ui.js';
import { isVisibleOnGlobe } from '../projections.js';

/*
 * Windy / earth.nullschool-style continuous vector field overlay.
 *
 * Lazily renders two cooperating HiDPI Canvas2D layers inside `#atlas-map`
 * (above MapLibre WebGL, below `.atlas-cluster-labels` / `.atlas-labels`):
 *   1. `.atlas-windy-heat`      — perceptual OKLab speed heatmap (0.25x buffer
 *                                 upscaled smoothly for silky < 6 ms renders).
 *   2. `.atlas-windy-particles` — decay-trail streamline particles with
 *                                 distinct wind vs currents personalities.
 *
 * Fetches zero bytes and runs zero RAF loops until `ocean-wind` or
 * `ocean-currents` is turned on. Automatically switches between global and
 * higher-resolution regional LOD crops when zoomed inside their bounds.
 */

const MAX_DPR = 2;
const HEAT_SCALE = 4; // Render heatmap at 1/4 CSS resolution (~360x225 @ 1440x900).
const HEAT_PREVIEW_SCALE = 8;
const LATTICE_STEP_PX = 16;
const REDUCED_MOTION_TICKS = 38;
const MAX_FIELD_CACHE = 16;
const BUCKET_COUNT = 7;

const WIND_MAX_SPEED = 30;
const CURRENTS_MAX_SPEED = 1.2;

const WIND_STOPS = Object.freeze([
  { v: 0.0, hex: '#1d3f7a', alphaDark: 0.22, alphaLight: 0.16 },
  { v: 4.0, hex: '#1f8fa8', alphaDark: 0.28, alphaLight: 0.21 },
  { v: 8.0, hex: '#2bc48a', alphaDark: 0.34, alphaLight: 0.26 },
  { v: 13.0, hex: '#e6b938', alphaDark: 0.40, alphaLight: 0.32 },
  { v: 18.0, hex: '#ee6c2e', alphaDark: 0.44, alphaLight: 0.37 },
  { v: 25.0, hex: '#c82d8e', alphaDark: 0.48, alphaLight: 0.41 },
  { v: 30.0, hex: '#8a2be2', alphaDark: 0.48, alphaLight: 0.42 },
]);

const CURRENTS_STOPS = Object.freeze([
  { v: 0.0, hex: '#0b1e3d', alphaDark: 0.18, alphaLight: 0.12 },
  { v: 0.12, hex: '#164b9a', alphaDark: 0.24, alphaLight: 0.18 },
  { v: 0.30, hex: '#08a9d6', alphaDark: 0.32, alphaLight: 0.25 },
  { v: 0.55, hex: '#2ee0b8', alphaDark: 0.40, alphaLight: 0.32 },
  { v: 0.95, hex: '#f6d465', alphaDark: 0.49, alphaLight: 0.39 },
  { v: 1.20, hex: '#fff1a8', alphaDark: 0.52, alphaLight: 0.42 },
]);

const WIND_PARTICLE_COLORS_DARK = Object.freeze([
  'rgba(218, 238, 255, 0.58)',
  'rgba(224, 246, 255, 0.72)',
  'rgba(232, 252, 246, 0.80)',
  'rgba(255, 245, 210, 0.86)',
  'rgba(255, 214, 178, 0.90)',
  'rgba(255, 184, 214, 0.94)',
  'rgba(246, 176, 255, 0.96)',
]);

const WIND_PARTICLE_COLORS_LIGHT = Object.freeze([
  'rgba(26, 62, 92, 0.48)',
  'rgba(18, 86, 108, 0.60)',
  'rgba(18, 104, 88, 0.68)',
  'rgba(138, 88, 16, 0.76)',
  'rgba(168, 62, 22, 0.82)',
  'rgba(138, 24, 86, 0.86)',
  'rgba(96, 26, 146, 0.90)',
]);

const CURRENTS_PARTICLE_COLORS_DARK = Object.freeze([
  'rgba(140, 212, 255, 0.52)',
  'rgba(128, 232, 255, 0.64)',
  'rgba(130, 248, 236, 0.74)',
  'rgba(176, 255, 232, 0.82)',
  'rgba(236, 252, 200, 0.88)',
  'rgba(255, 244, 178, 0.92)',
  'rgba(255, 248, 204, 0.95)',
]);

const CURRENTS_PARTICLE_COLORS_LIGHT = Object.freeze([
  'rgba(16, 62, 118, 0.46)',
  'rgba(10, 96, 138, 0.58)',
  'rgba(10, 122, 124, 0.66)',
  'rgba(16, 128, 104, 0.74)',
  'rgba(116, 98, 20, 0.80)',
  'rgba(146, 86, 16, 0.85)',
  'rgba(132, 62, 14, 0.88)',
]);

const CARDINALS_EN = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
const BEAUFORT_THRESHOLDS = Object.freeze([0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7]);
const WIND_TICKS = Object.freeze([0, 5, 10, 15, 20, 30]);
const CURRENTS_TICKS = Object.freeze([0, 0.2, 0.4, 0.8, 1.2]);

/* ----------------------------------------------------------- color math */

function hexToRgb3(hex) {
  const clean = String(hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c) {
  const x = Math.max(0, Math.min(1, c));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * (x ** (1 / 2.4)) - 0.055;
}

function rgbToOklab([r, g, b]) {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [
    Math.max(0, Math.min(255, Math.round(linearToSrgb(lr) * 255))),
    Math.max(0, Math.min(255, Math.round(linearToSrgb(lg) * 255))),
    Math.max(0, Math.min(255, Math.round(linearToSrgb(lb) * 255))),
  ];
}

const rampLutCache = new Map();

export function buildFieldRampLut(kind, isDark = true) {
  const key = `${kind}:${isDark ? 'd' : 'l'}`;
  const cached = rampLutCache.get(key);
  if (cached) return cached;
  const isCurrents = kind === 'currents';
  const stops = isCurrents ? CURRENTS_STOPS : WIND_STOPS;
  const maxVal = isCurrents ? CURRENTS_MAX_SPEED : WIND_MAX_SPEED;
  const labs = stops.map((s) => rgbToOklab(hexToRgb3(s.hex)));
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i += 1) {
    const val = (i / 255) * maxVal;
    let s = 0;
    while (s < stops.length - 2 && val > stops[s + 1].v) s += 1;
    const s0 = stops[s];
    const s1 = stops[s + 1];
    const span = Math.max(1e-6, s1.v - s0.v);
    const t = Math.max(0, Math.min(1, (val - s0.v) / span));
    const a = labs[s];
    const b = labs[s + 1];
    const [r, g, bl] = oklabToRgb([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ]);
    const a0 = isDark ? s0.alphaDark : s0.alphaLight;
    const a1 = isDark ? s1.alphaDark : s1.alphaLight;
    const alpha = a0 + (a1 - a0) * t;
    const o = i * 4;
    lut[o] = r;
    lut[o + 1] = g;
    lut[o + 2] = bl;
    lut[o + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
  }
  rampLutCache.set(key, lut);
  return lut;
}

export function rampCssGradient(kind) {
  const isCurrents = kind === 'currents';
  const stops = isCurrents ? CURRENTS_STOPS : WIND_STOPS;
  const maxVal = isCurrents ? CURRENTS_MAX_SPEED : WIND_MAX_SPEED;
  const parts = stops.map((s) => `${s.hex} ${((s.v / maxVal) * 100).toFixed(1)}%`);
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

/* ----------------------------------------------------- decoding & math */

export function normalizeLon(lon) {
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) x = 180;
  return x;
}

export function decodeFieldRgba(rgba, width, height, meta = {}) {
  const uMin = Number.isFinite(meta.uMin) ? meta.uMin : -30;
  const uMax = Number.isFinite(meta.uMax) ? meta.uMax : 30;
  const vMin = Number.isFinite(meta.vMin) ? meta.vMin : -30;
  const vMax = Number.isFinite(meta.vMax) ? meta.vMax : 30;
  const uSpan = uMax - uMin;
  const vSpan = vMax - vMin;
  const count = width * height;
  const u = new Float32Array(count);
  const v = new Float32Array(count);
  const valid = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    if (rgba[o + 2] >= 128) {
      valid[i] = 1;
      u[i] = uMin + (rgba[o] / 255) * uSpan;
      v[i] = vMin + (rgba[o + 1] / 255) * vSpan;
    } else {
      valid[i] = 0;
    }
  }
  const bounds = Array.isArray(meta.bounds) && meta.bounds.length === 4
    ? meta.bounds.map(Number)
    : [-180, -80, 180, 80];
  const isGlobal = (bounds[2] - bounds[0]) >= 359.5;
  return {
    id: meta.id || 'global',
    label: meta.label || null,
    file: meta.file || '',
    bounds,
    isGlobal,
    width,
    height,
    uMin,
    uMax,
    vMin,
    vMax,
    resolutionDeg: Number(meta.resolutionDeg) || (bounds[2] - bounds[0]) / Math.max(1, width),
    minZoom: Number(meta.minZoom) || 0,
    sourceTime: meta.sourceTime || '',
    units: meta.units || 'm/s',
    attribution: meta.attribution || '',
    u,
    v,
    valid,
  };
}

export function sampleGridBilinear(grid, lon, lat) {
  if (!grid || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const [west, south, east, north] = grid.bounds;
  if (lat < south || lat > north) return null;
  const spanLat = north - south;
  const spanLon = east - west;
  if (spanLat <= 0 || spanLon <= 0 || grid.width < 1 || grid.height < 1) return null;

  let gx;
  let ix0;
  let ix1;
  let tx;
  if (grid.isGlobal) {
    const nLon = normalizeLon(lon);
    gx = ((nLon - west) / spanLon) * grid.width;
    const fx = Math.floor(gx);
    ix0 = ((fx % grid.width) + grid.width) % grid.width;
    ix1 = (ix0 + 1) % grid.width;
    tx = gx - fx;
  } else {
    let rLon = lon;
    if (rLon < west) rLon += 360;
    else if (rLon > east) rLon -= 360;
    if (rLon < west || rLon > east) {
      if (lon < west || lon > east) return null;
      rLon = lon;
    }
    if (grid.width === 1) {
      ix0 = 0;
      ix1 = 0;
      tx = 0;
    } else {
      gx = ((rLon - west) / spanLon) * (grid.width - 1);
      ix0 = Math.min(grid.width - 2, Math.max(0, Math.floor(gx)));
      ix1 = ix0 + 1;
      tx = Math.max(0, Math.min(1, gx - ix0));
    }
  }

  let iy0;
  let iy1;
  let ty;
  if (grid.height === 1) {
    iy0 = 0;
    iy1 = 0;
    ty = 0;
  } else {
    const gy = ((north - lat) / spanLat) * (grid.height - 1);
    iy0 = Math.min(grid.height - 2, Math.max(0, Math.floor(gy)));
    iy1 = iy0 + 1;
    ty = Math.max(0, Math.min(1, gy - iy0));
  }

  const row0 = iy0 * grid.width;
  const row1 = iy1 * grid.width;
  const i00 = row0 + ix0;
  const i10 = row0 + ix1;
  const i01 = row1 + ix0;
  const i11 = row1 + ix1;

  const v00 = grid.valid[i00];
  const v10 = grid.valid[i10];
  const v01 = grid.valid[i01];
  const v11 = grid.valid[i11];
  const validCount = v00 + v10 + v01 + v11;
  if (validCount === 0) return null;

  if (validCount === 4) {
    const omx = 1 - tx;
    const omy = 1 - ty;
    const w00 = omx * omy;
    const w10 = tx * omy;
    const w01 = omx * ty;
    const w11 = tx * ty;
    return [
      grid.u[i00] * w00 + grid.u[i10] * w10 + grid.u[i01] * w01 + grid.u[i11] * w11,
      grid.v[i00] * w00 + grid.v[i10] * w10 + grid.v[i01] * w01 + grid.v[i11] * w11,
    ];
  }

  const omx = 1 - tx;
  const omy = 1 - ty;
  const w00 = v00 ? omx * omy : 0;
  const w10 = v10 ? tx * omy : 0;
  const w01 = v01 ? omx * ty : 0;
  const w11 = v11 ? tx * ty : 0;
  const wSum = w00 + w10 + w01 + w11;
  if (wSum <= 0.5) return null;
  return [
    (grid.u[i00] * w00 + grid.u[i10] * w10 + grid.u[i01] * w01 + grid.u[i11] * w11) / wSum,
    (grid.v[i00] * w00 + grid.v[i10] * w10 + grid.v[i01] * w01 + grid.v[i11] * w11) / wSum,
  ];
}

export function regionsIntersect(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 4 || b.length < 4) return false;
  if (a[3] < b[1] || a[1] > b[3]) return false;
  const [aw, , ae] = a;
  const [bw, , be] = b;
  if (ae - aw >= 360 || be - bw >= 360) return true;
  const shifts = [-360, 0, 360];
  for (const s of shifts) {
    if (ae + s >= bw && aw + s <= be) return true;
  }
  return false;
}

function regionEdgeFactor(bounds, lon, lat, featherDeg = 0.8) {
  const [west, south, east, north] = bounds;
  let rLon = lon;
  if (rLon < west) rLon += 360;
  else if (rLon > east) rLon -= 360;
  const dx = Math.min(rLon - west, east - rLon);
  const dy = Math.min(lat - south, north - lat);
  const d = Math.min(dx, dy);
  if (d <= 0) return 0;
  if (d >= featherDeg) return 1;
  return d / featherDeg;
}

export function flowBearingDeg(u, v) {
  return ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360;
}

export function cardinalDirection(deg) {
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return CARDINALS_EN[idx];
}

export function beaufortScale(speedMs) {
  const s = Math.max(0, Number(speedMs) || 0);
  for (let i = 0; i < BEAUFORT_THRESHOLDS.length; i += 1) {
    if (s < BEAUFORT_THRESHOLDS[i]) return i;
  }
  return 12;
}

export function formatUtcTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z`;
}

function safeUiText(locale, key, zhFallback, enFallback, ...args) {
  const dict = UI_TEXT[locale] || UI_TEXT.en || UI_TEXT.zh;
  if (dict && Object.hasOwn(dict, key)) return uiText(locale, key, ...args);
  const fallback = locale === 'en' ? enFallback : zhFallback;
  return typeof fallback === 'function' ? fallback(...args) : fallback;
}

export function formatWindReadout(speedMs, bearingDeg, locale = 'zh') {
  const kt = Math.round(speedMs * 1.943844);
  const bft = beaufortScale(speedMs);
  const dict = UI_TEXT[locale] || UI_TEXT.en || UI_TEXT.zh;
  const rawBft = dict && Object.hasOwn(dict, 'windyBeaufort') ? uiText(locale, 'windyBeaufort', bft) : null;
  let bftText;
  if (typeof rawBft === 'string' && rawBft.includes(String(bft))) {
    bftText = rawBft;
  } else if (typeof rawBft === 'string' && rawBft.trim()) {
    bftText = locale === 'en' ? `${rawBft} ${bft}` : `${bft}${rawBft}`;
  } else {
    bftText = locale === 'en' ? `Bft ${bft}` : `${bft}级`;
  }
  const dir = cardinalDirection(bearingDeg);
  return `${speedMs.toFixed(1)} m/s · ${kt} kt · ${bftText} · ${Math.round(bearingDeg)}° ${dir}`;
}

export function formatCurrentsReadout(speedMs, bearingDeg) {
  const cmps = Math.round(speedMs * 100);
  const dir = cardinalDirection(bearingDeg);
  return `${speedMs.toFixed(2)} m/s · ${cmps} cm/s · ${Math.round(bearingDeg)}° ${dir}`;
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

function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet(map, key, val, limit = MAX_FIELD_CACHE) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/* ----------------------------------------------------- PNG field loader */

async function fetchAndDecodeField(url, meta) {
  const resolved = new URL(url, window.location.href).href;
  const response = await fetch(resolved);
  if (!response.ok) throw new Error(`Vector field HTTP ${response.status}: ${url}`);
  const blob = await response.blob();
  let width = 0;
  let height = 0;
  let imageSource = null;
  let needsClose = false;

  if (typeof createImageBitmap === 'function') {
    try {
      imageSource = await createImageBitmap(blob, {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      });
      width = imageSource.width;
      height = imageSource.height;
      needsClose = true;
    } catch {
      imageSource = null;
    }
  }

  if (!imageSource) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      imageSource = await new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Vector field decode failed: ${url}`));
        img.src = objectUrl;
      });
      width = imageSource.naturalWidth || imageSource.width;
      height = imageSource.naturalHeight || imageSource.height;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  try {
    if (!width || !height) throw new Error(`Vector field has zero size: ${url}`);
    const scratch = document.createElement('canvas');
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable for vector field decode');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(imageSource, 0, 0);
    const data = ctx.getImageData(0, 0, width, height).data;
    return decodeFieldRgba(data, width, height, meta);
  } finally {
    if (needsClose && typeof imageSource?.close === 'function') {
      imageSource.close();
    }
  }
}

/* ----------------------------------------------------- controller setup */

function buildWindSourcesList(fields) {
  const list = [];
  for (const [fieldKey, entry] of Object.entries(fields || {})) {
    if (entry?.kind !== 'wind' || !entry?.global?.file) continue;
    list.push({
      sourceId: entry.sourceId || fieldKey.replace(/^wind-/, ''),
      fieldKey,
      entry,
    });
  }
  return list;
}

function particleTargetCount(kind, cssW, cssH) {
  const isMobile = cssW < 640;
  if (kind === 'currents') {
    if (isMobile) return 1000;
    const scaled = Math.round(2400 * Math.sqrt((cssW * cssH) / (1440 * 900)));
    return Math.max(900, Math.min(2800, scaled));
  }
  if (isMobile) return 1500;
  const scaled = Math.round(3600 * Math.sqrt((cssW * cssH) / (1440 * 900)));
  return Math.max(1200, Math.min(4200, scaled));
}

function speedBucket(speed, maxVal) {
  if (speed <= 0) return 0;
  const ratio = Math.min(0.999, speed / maxVal);
  return Math.max(0, Math.min(BUCKET_COUNT - 1, Math.floor(ratio * BUCKET_COUNT)));
}

function createEmptyProbeSvg() {
  const svg = svgNode('svg', {
    class: 'atlas-windy-arrow',
    viewBox: '0 0 16 16',
    width: '14',
    height: '14',
    'aria-hidden': 'true',
  });
  const path = svgNode('path', {
    d: 'M8 1.8 12.2 13.4 8 10.9 3.8 13.4Z',
    fill: 'currentColor',
  });
  svg.appendChild(path);
  return svg;
}

export function hasVectorFieldForLayer(doc, layerId) {
  const fields = doc?.vectorFields?.fields;
  if (!fields || typeof fields !== 'object') return false;
  if (layerId === 'ocean-wind') {
    return Object.values(fields).some((entry) => entry?.kind === 'wind' && entry?.global?.file);
  }
  if (layerId === 'ocean-currents') {
    return Object.values(fields).some((entry) => entry?.kind === 'currents' && entry?.global?.file);
  }
  return false;
}

export function createWindyFieldController(map, doc, state, options = {}) {
  const fields = doc?.vectorFields?.fields || {};
  const windSources = buildWindSourcesList(fields);
  const currentsEntry = Object.entries(fields).find(([, entry]) => entry?.kind === 'currents' && entry?.global?.file) || null;
  const currentsFieldKey = currentsEntry ? currentsEntry[0] : null;
  const getTokens = typeof options.getTokens === 'function' ? options.getTokens : () => doc?.theme?.tokens || {};

  let windVisible = state.visibility['ocean-wind'] !== false && windSources.length > 0;
  let currentsVisible = state.visibility['ocean-currents'] !== false && Boolean(currentsFieldKey);
  let lastEnabled = currentsVisible && !windVisible ? 'ocean-currents' : 'ocean-wind';
  let windSourceId = windSources.find((s) => s.sourceId === 'gfs')?.sourceId || windSources[0]?.sourceId || null;

  const gridCache = new Map();
  const inflight = new Map();
  const failedUrls = new Set();
  let pendingSync = Promise.resolve();

  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let destroyed = false;
  let isMoving = false;
  let lastProjectionType = map.getProjection?.()?.type || 'mercator';

  // Lazily mounted DOM elements (zero overhead when both layers start off).
  let heatCanvas = null;
  let heatCtx = null;
  let heatOffscreen = null;
  let heatOffCtx = null;
  let heatImgData = null;
  let particleCanvas = null;
  let particleCtx = null;
  let resizeObserver = null;
  let listenersAttached = false;

  // Screen <-> Geo lattice cache (updated on moveend / resize / projection).
  let lattice = null;

  // Particle simulation state.
  let windParticles = [];
  let currentsParticles = [];
  let raf = 0;
  let lastFrameMs = 0;
  let tickCount = 0;
  let previewTimer = 0;
  let needsHeatRender = false;
  let pointerProbe = null;
  let lastPointerEvent = null;
  let probeRaf = 0;

  // Floating HUD elements (created once, hidden when both layers off).
  const appEl = byId('atlas-app') || document.body;
  const hudEl = document.createElement('div');
  hudEl.id = 'atlas-windy-hud';
  hudEl.className = 'atlas-windy-hud';
  hudEl.setAttribute('role', 'region');
  hudEl.hidden = true;

  const rowEl = document.createElement('div');
  rowEl.className = 'atlas-windy-row';
  const sourcesEl = document.createElement('div');
  sourcesEl.className = 'atlas-windy-sources';
  sourcesEl.setAttribute('role', 'group');
  const sourceButtons = new Map();
  for (const src of windSources) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'atlas-windy-src-btn';
    btn.dataset.windSource = src.sourceId;
    btn.setAttribute('aria-pressed', src.sourceId === windSourceId ? 'true' : 'false');
    btn.addEventListener('click', () => {
      setWindSource(src.sourceId);
    });
    sourceButtons.set(src.sourceId, btn);
    sourcesEl.appendChild(btn);
  }
  const lodEl = document.createElement('span');
  lodEl.className = 'atlas-windy-lod';
  const timeEl = document.createElement('span');
  timeEl.className = 'atlas-windy-time';
  rowEl.append(sourcesEl, lodEl, timeEl);

  const scaleRowEl = document.createElement('div');
  scaleRowEl.className = 'atlas-windy-scale-row';
  const rampEl = document.createElement('div');
  rampEl.className = 'atlas-windy-ramp';
  const ticksEl = document.createElement('div');
  ticksEl.className = 'atlas-windy-ticks';
  scaleRowEl.append(rampEl, ticksEl);

  const probeEl = document.createElement('div');
  probeEl.className = 'atlas-windy-probe';
  const probeArrowSvg = createEmptyProbeSvg();
  probeArrowSvg.style.display = 'none';
  const probeTextEl = document.createElement('span');
  probeTextEl.className = 'atlas-windy-probe-text';
  probeEl.append(probeArrowSvg, probeTextEl);

  hudEl.append(rowEl, scaleRowEl, probeEl);
  appEl.appendChild(hudEl);

  function getActiveWindSourceObj() {
    return windSources.find((s) => s.sourceId === windSourceId) || windSources[0] || null;
  }

  function getFieldInfoForLayer(layerId) {
    if (layerId === 'ocean-currents' && currentsFieldKey) {
      return { fieldKey: currentsFieldKey, entry: fields[currentsFieldKey], kind: 'currents', layerId };
    }
    const windObj = getActiveWindSourceObj();
    if (layerId === 'ocean-wind' && windObj) {
      return { fieldKey: windObj.fieldKey, entry: windObj.entry, kind: 'wind', layerId };
    }
    return null;
  }

  function activeHeatmapLayerId() {
    if (windVisible && currentsVisible) {
      return lastEnabled === 'ocean-currents' ? 'ocean-currents' : 'ocean-wind';
    }
    if (currentsVisible) return 'ocean-currents';
    if (windVisible) return 'ocean-wind';
    return null;
  }

  function isEnabled() {
    return windVisible || currentsVisible;
  }

  function getViewBoundsArray() {
    try {
      const b = map.getBounds?.();
      if (!b) return [-180, -80, 180, 80];
      return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    } catch {
      return [-180, -80, 180, 80];
    }
  }

  function sortedCandidateRegions(entry, zoom, viewBounds) {
    const regions = Array.isArray(entry?.regions) ? entry.regions : [];
    const matching = [];
    for (const region of regions) {
      if (!region?.file || !Array.isArray(region.bounds)) continue;
      if (zoom < (Number(region.minZoom) || 0)) continue;
      if (!regionsIntersect(region.bounds, viewBounds)) continue;
      matching.push(region);
    }
    matching.sort((a, b) => {
      const resDiff = (Number(a.resolutionDeg) || 1) - (Number(b.resolutionDeg) || 1);
      if (Math.abs(resDiff) > 1e-6) return resDiff;
      const areaA = (a.bounds[2] - a.bounds[0]) * (a.bounds[3] - a.bounds[1]);
      const areaB = (b.bounds[2] - b.bounds[0]) * (b.bounds[3] - b.bounds[1]);
      return areaA - areaB;
    });
    return matching;
  }

  function ensureGridLoaded(url, meta) {
    if (!url || failedUrls.has(url)) return Promise.resolve(null);
    const cached = lruGet(gridCache, url);
    if (cached) return Promise.resolve(cached);
    if (inflight.has(url)) return inflight.get(url);
    const task = fetchAndDecodeField(url, meta)
      .then((grid) => {
        lruSet(gridCache, url, grid, MAX_FIELD_CACHE);
        return grid;
      })
      .catch((error) => {
        failedUrls.add(url);
        console.warn('[atlas] windy field load failed:', url, error?.message || error);
        return null;
      })
      .finally(() => {
        inflight.delete(url);
      });
    inflight.set(url, task);
    return task;
  }

  function ensureVisibleFieldsLoaded() {
    const tasks = [];
    const zoom = map.getZoom?.() ?? 0;
    const viewBounds = getViewBoundsArray();
    const targets = [];
    if (windVisible) {
      const info = getFieldInfoForLayer('ocean-wind');
      if (info) targets.push(info);
    }
    if (currentsVisible) {
      const info = getFieldInfoForLayer('ocean-currents');
      if (info) targets.push(info);
    }
    for (const info of targets) {
      const g = info.entry.global;
      if (g?.file && !gridCache.has(g.file) && !failedUrls.has(g.file)) {
        tasks.push(ensureGridLoaded(g.file, { ...g, id: 'global' }));
      }
      const candidates = sortedCandidateRegions(info.entry, zoom, viewBounds);
      for (const region of candidates) {
        if (!gridCache.has(region.file) && !failedUrls.has(region.file)) {
          tasks.push(ensureGridLoaded(region.file, { ...region, label: region.label || info.entry.label }));
        }
      }
    }
    if (!tasks.length) return Promise.resolve();
    const syncTask = Promise.all(tasks).then(() => {
      if (destroyed || !isEnabled()) return;
      updateHud();
      if (!isMoving) {
        renderHeatmap(HEAT_SCALE);
        resetParticles();
        if (!isReducedMotion() && (windParticles.length || currentsParticles.length)) {
          clearParticles();
          tickCount = 0;
          for (let i = 0; i < 14; i += 1) tickOnce();
        }
        ensureLoop();
      }
    });
    pendingSync = Promise.allSettled([pendingSync, syncTask]).then(() => undefined);
    return syncTask;
  }

  function activeRegionsForInfo(info) {
    if (!info) return { globalGrid: null, loadedRegions: [], bestRegion: null };
    const zoom = map.getZoom?.() ?? 0;
    const viewBounds = getViewBoundsArray();
    const globalGrid = info.entry.global?.file ? gridCache.get(info.entry.global.file) || null : null;
    const candidates = sortedCandidateRegions(info.entry, zoom, viewBounds);
    const loadedRegions = [];
    for (const region of candidates) {
      const grid = gridCache.get(region.file);
      if (grid) loadedRegions.push({ region, grid });
    }
    return {
      globalGrid,
      loadedRegions,
      bestRegion: loadedRegions[0] || null,
    };
  }

  function sampleField(info, lon, lat, precomputed = null) {
    if (!info) return null;
    const { globalGrid, loadedRegions } = precomputed || activeRegionsForInfo(info);
    for (let i = 0; i < loadedRegions.length; i += 1) {
      const { region, grid } = loadedRegions[i];
      const regVec = sampleGridBilinear(grid, lon, lat);
      if (!regVec) continue;
      let u = regVec[0];
      let v = regVec[1];
      if (globalGrid && !grid.isGlobal) {
        const edge = regionEdgeFactor(grid.bounds, lon, lat, 0.8);
        if (edge < 1) {
          const globVec = sampleGridBilinear(globalGrid, lon, lat);
          if (globVec) {
            u = globVec[0] + (u - globVec[0]) * edge;
            v = globVec[1] + (v - globVec[1]) * edge;
          }
        }
      }
      return {
        u,
        v,
        speed: Math.hypot(u, v),
        grid,
        region,
        isHighRes: true,
      };
    }
    if (globalGrid) {
      const vec = sampleGridBilinear(globalGrid, lon, lat);
      if (vec) {
        return {
          u: vec[0],
          v: vec[1],
          speed: Math.hypot(vec[0], vec[1]),
          grid: globalGrid,
          region: null,
          isHighRes: false,
        };
      }
    }
    return null;
  }

  /* --------------------------------------------------- DOM & canvas setup */

  function mountCanvases() {
    if (heatCanvas || typeof document === 'undefined') return;
    const container = typeof map.getContainer === 'function' ? map.getContainer() : null;
    if (!container) return;

    heatCanvas = document.createElement('canvas');
    heatCanvas.className = 'atlas-windy-heat';
    heatCanvas.setAttribute('aria-hidden', 'true');
    heatCanvas.style.position = 'absolute';
    heatCanvas.style.inset = '0';
    heatCanvas.style.width = '100%';
    heatCanvas.style.height = '100%';
    heatCanvas.style.pointerEvents = 'none';
    heatCanvas.style.zIndex = '1';

    particleCanvas = document.createElement('canvas');
    particleCanvas.className = 'atlas-windy-particles';
    particleCanvas.setAttribute('aria-hidden', 'true');
    particleCanvas.style.position = 'absolute';
    particleCanvas.style.inset = '0';
    particleCanvas.style.width = '100%';
    particleCanvas.style.height = '100%';
    particleCanvas.style.pointerEvents = 'none';
    particleCanvas.style.zIndex = '1';

    const insertBeforeEl =
      container.querySelector('.atlas-flow-canvas') ||
      container.querySelector('.atlas-cluster-labels') ||
      container.querySelector('.atlas-labels') ||
      null;
    if (insertBeforeEl) {
      container.insertBefore(heatCanvas, insertBeforeEl);
      container.insertBefore(particleCanvas, insertBeforeEl);
    } else {
      container.appendChild(heatCanvas);
      container.appendChild(particleCanvas);
    }

    heatCtx = heatCanvas.getContext('2d');
    particleCtx = particleCanvas.getContext('2d');
    heatOffscreen = document.createElement('canvas');
    heatOffCtx = heatOffscreen.getContext('2d');

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(syncSize);
      resizeObserver.observe(container);
    }
    syncSize();
  }

  function syncSize() {
    if (destroyed || !heatCanvas || !particleCanvas) return;
    const container = map.getContainer?.();
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const nextW = Math.max(0, Math.round(rect.width || container.clientWidth || 0));
    const nextH = Math.max(0, Math.round(rect.height || container.clientHeight || 0));
    const nextDpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, MAX_DPR);
    if (nextW === cssW && nextH === cssH && nextDpr === dpr) return;
    cssW = nextW;
    cssH = nextH;
    dpr = nextDpr;
    const bw = Math.max(1, Math.round(cssW * dpr));
    const bh = Math.max(1, Math.round(cssH * dpr));
    heatCanvas.width = bw;
    heatCanvas.height = bh;
    particleCanvas.width = bw;
    particleCanvas.height = bh;
    lattice = null;
    heatImgData = null;
    if (isEnabled() && cssW > 0 && cssH > 0) {
      clearParticles();
      renderHeatmap(HEAT_SCALE);
      resetParticles();
      ensureLoop();
    }
  }

  function clearHeatmap() {
    if (!heatCtx || !cssW || !cssH) return;
    heatCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    heatCtx.clearRect(0, 0, cssW, cssH);
  }

  function clearParticles() {
    if (!particleCtx || !cssW || !cssH) return;
    particleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    particleCtx.globalCompositeOperation = 'source-over';
    particleCtx.clearRect(0, 0, cssW, cssH);
  }

  /* --------------------------------------------------- screen <-> geo map */

  function isScreenPointOnGlobe(sx, sy, ll, isGlobe) {
    if (!ll || !Number.isFinite(ll.lng) || !Number.isFinite(ll.lat)) return false;
    if (!isGlobe) return true;
    if (!isVisibleOnGlobe(map, ll.lng, ll.lat)) return false;
    const pt = map.project([ll.lng, ll.lat]);
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
    const dx = pt.x - sx;
    const dy = pt.y - sy;
    return (dx * dx + dy * dy) <= 49;
  }

  function buildLattice() {
    if (cssW <= 0 || cssH <= 0) return null;
    const step = LATTICE_STEP_PX;
    const cols = Math.ceil(cssW / step) + 1;
    const rows = Math.ceil(cssH / step) + 1;
    const size = cols * rows;
    const lngs = new Float64Array(size);
    const lats = new Float64Array(size);
    const vis = new Uint8Array(size);
    const projType = map.getProjection?.()?.type || 'mercator';
    const isGlobe = projType === 'globe';
    lastProjectionType = projType;

    for (let r = 0; r < rows; r += 1) {
      const sy = Math.min(cssH, r * step);
      const rowOff = r * cols;
      for (let c = 0; c < cols; c += 1) {
        const sx = Math.min(cssW, c * step);
        let ll = null;
        try {
          ll = map.unproject([sx, sy]);
        } catch {
          ll = null;
        }
        const idx = rowOff + c;
        if (isScreenPointOnGlobe(sx, sy, ll, isGlobe)) {
          lngs[idx] = ll.lng;
          lats[idx] = ll.lat;
          vis[idx] = 1;
        } else {
          vis[idx] = 0;
        }
      }
    }
    lattice = { step, cols, rows, lngs, lats, vis, isGlobe, projType };
    return lattice;
  }

  function ensureLattice() {
    const projType = map.getProjection?.()?.type || 'mercator';
    if (!lattice || lattice.projType !== projType) return buildLattice();
    return lattice;
  }

  function screenToLonLat(sx, sy, latCache) {
    if (!latCache) return null;
    const { step, cols, rows, lngs, lats, vis, isGlobe } = latCache;
    const fx = Math.max(0, Math.min(cols - 1.0001, sx / step));
    const fy = Math.max(0, Math.min(rows - 1.0001, sy / step));
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fy);
    const tx = fx - c0;
    const ty = fy - r0;
    const i00 = r0 * cols + c0;
    const i10 = i00 + 1;
    const i01 = i00 + cols;
    const i11 = i01 + 1;

    if (vis[i00] && vis[i10] && vis[i01] && vis[i11]) {
      const l00 = lngs[i00];
      const l10 = lngs[i10];
      const l01 = lngs[i01];
      const l11 = lngs[i11];
      if (
        Math.abs(l10 - l00) < 90 &&
        Math.abs(l01 - l00) < 90 &&
        Math.abs(l11 - l00) < 90
      ) {
        const omx = 1 - tx;
        const omy = 1 - ty;
        return [
          l00 * omx * omy + l10 * tx * omy + l01 * omx * ty + l11 * tx * ty,
          lats[i00] * omx * omy + lats[i10] * tx * omy + lats[i01] * omx * ty + lats[i11] * tx * ty,
        ];
      }
    } else if (!vis[i00] && !vis[i10] && !vis[i01] && !vis[i11]) {
      return null;
    }

    try {
      const ll = map.unproject([sx, sy]);
      if (!isScreenPointOnGlobe(sx, sy, ll, isGlobe)) return null;
      return [ll.lng, ll.lat];
    } catch {
      return null;
    }
  }

  /* --------------------------------------------------- heatmap rendering */

  function renderHeatmap(scale = HEAT_SCALE) {
    if (destroyed || !heatCanvas || !heatCtx || !heatOffscreen || !heatOffCtx) return;
    if (cssW <= 0 || cssH <= 0) return;
    const layerId = activeHeatmapLayerId();
    if (!layerId) {
      clearHeatmap();
      return;
    }
    const info = getFieldInfoForLayer(layerId);
    const activeData = activeRegionsForInfo(info);
    if (!activeData.globalGrid && !activeData.loadedRegions.length) {
      clearHeatmap();
      return;
    }

    const latCache = ensureLattice();
    if (!latCache) return;

    const rw = Math.max(1, Math.ceil(cssW / scale));
    const rh = Math.max(1, Math.ceil(cssH / scale));
    if (heatOffscreen.width !== rw || heatOffscreen.height !== rh) {
      heatOffscreen.width = rw;
      heatOffscreen.height = rh;
      heatImgData = heatOffCtx.createImageData(rw, rh);
    } else if (!heatImgData || heatImgData.width !== rw || heatImgData.height !== rh) {
      heatImgData = heatOffCtx.createImageData(rw, rh);
    }

    const dark = isDarkTheme(getTokens());
    const isCurrents = info.kind === 'currents';
    const maxVal = isCurrents ? CURRENTS_MAX_SPEED : WIND_MAX_SPEED;
    const invMaxToIdx = 255 / maxVal;
    const lut = buildFieldRampLut(info.kind, dark);
    const pixels = heatImgData.data;
    pixels.fill(0);

    const halfScale = scale * 0.5;
    for (let y = 0; y < rh; y += 1) {
      const sy = y * scale + halfScale;
      const rowOff = y * rw;
      for (let x = 0; x < rw; x += 1) {
        const sx = x * scale + halfScale;
        const ll = screenToLonLat(sx, sy, latCache);
        if (!ll) continue;
        const sampled = sampleField(info, ll[0], ll[1], activeData);
        if (!sampled) continue;
        let idx = Math.round(sampled.speed * invMaxToIdx);
        if (idx < 0) idx = 0;
        else if (idx > 255) idx = 255;
        const lo = idx * 4;
        const po = (rowOff + x) * 4;
        pixels[po] = lut[lo];
        pixels[po + 1] = lut[lo + 1];
        pixels[po + 2] = lut[lo + 2];
        pixels[po + 3] = lut[lo + 3];
      }
    }

    heatOffCtx.putImageData(heatImgData, 0, 0);
    heatCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    heatCtx.clearRect(0, 0, cssW, cssH);
    heatCtx.imageSmoothingEnabled = true;
    heatCtx.imageSmoothingQuality = 'high';
    heatCtx.drawImage(heatOffscreen, 0, 0, cssW, cssH);
    needsHeatRender = false;
  }

  /* ------------------------------------------------- particle simulation */

  function spawnParticle(info, activeData, latCache, maxAgeMin, maxAgeMax) {
    const maxAge = maxAgeMin + Math.floor(Math.random() * (maxAgeMax - maxAgeMin + 1));
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const sx = Math.random() * cssW;
      const sy = Math.random() * cssH;
      const ll = screenToLonLat(sx, sy, latCache);
      if (!ll) continue;
      if (!sampleField(info, ll[0], ll[1], activeData)) continue;
      return {
        lon: normalizeLon(ll[0]),
        lat: ll[1],
        age: Math.floor(Math.random() * maxAge),
        maxAge,
      };
    }
    return {
      lon: 0,
      lat: 0,
      age: maxAge,
      maxAge,
      dead: true,
    };
  }

  function resetParticles() {
    if (destroyed || cssW <= 0 || cssH <= 0) {
      windParticles = [];
      currentsParticles = [];
      return;
    }
    const latCache = ensureLattice();
    if (windVisible) {
      const info = getFieldInfoForLayer('ocean-wind');
      const data = activeRegionsForInfo(info);
      if (data.globalGrid || data.loadedRegions.length) {
        const count = particleTargetCount('wind', cssW, cssH);
        windParticles = new Array(count);
        for (let i = 0; i < count; i += 1) {
          windParticles[i] = spawnParticle(info, data, latCache, 55, 90);
        }
      } else {
        windParticles = [];
      }
    } else {
      windParticles = [];
    }

    if (currentsVisible) {
      const info = getFieldInfoForLayer('ocean-currents');
      const data = activeRegionsForInfo(info);
      if (data.globalGrid || data.loadedRegions.length) {
        const count = particleTargetCount('currents', cssW, cssH);
        currentsParticles = new Array(count);
        for (let i = 0; i < count; i += 1) {
          currentsParticles[i] = spawnParticle(info, data, latCache, 90, 140);
        }
      } else {
        currentsParticles = [];
      }
    } else {
      currentsParticles = [];
    }
  }

  function stepParticleGroup(group, info, activeData, latCache, cfg, dark) {
    if (!group.length || !particleCtx) return;
    const zoom = map.getZoom?.() ?? 1.5;
    const projType = latCache.projType;
    const isGlobe = latCache.isGlobe;
    const isMercator = projType === 'mercator';
    const degPerPx = 360 / (512 * Math.pow(2, zoom));
    const maxStepPx = cfg.maxStepPx;
    const velPxPerUnit = cfg.velPxPerUnit;
    const maxSpeed = cfg.maxSpeed;
    const colors = dark ? cfg.colorsDark : cfg.colorsLight;
    const buckets = Array.from({ length: BUCKET_COUNT }, () => []);

    for (let i = 0; i < group.length; i += 1) {
      let p = group[i];
      if (p.dead || p.age >= p.maxAge) {
        p = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        group[i] = p;
        if (p.dead) continue;
      }
      const sampled = sampleField(info, p.lon, p.lat, activeData);
      if (!sampled || (isGlobe && !isVisibleOnGlobe(map, p.lon, p.lat))) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }

      const prevLon = p.lon;
      const prevLat = p.lat;
      const latRad = (prevLat * Math.PI) / 180;
      const cosLat = Math.max(0.24, Math.cos(latRad));

      let stepScale = velPxPerUnit;
      const rawPx = sampled.speed * velPxPerUnit;
      if (rawPx > maxStepPx && rawPx > 0) stepScale = maxStepPx / sampled.speed;

      let dLon;
      let dLat;
      if (isMercator) {
        dLon = sampled.u * stepScale * degPerPx;
        dLat = sampled.v * stepScale * degPerPx * cosLat;
      } else {
        dLon = (sampled.u * stepScale * degPerPx) / cosLat;
        dLat = sampled.v * stepScale * degPerPx;
      }

      const nextLon = normalizeLon(prevLon + dLon);
      const nextLat = prevLat + dLat;
      p.age += 1;

      if (nextLat < -82 || nextLat > 82 || Math.abs(nextLon - prevLon) > 45) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }
      if (isGlobe && !isVisibleOnGlobe(map, nextLon, nextLat)) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }

      const pt0 = map.project([prevLon, prevLat]);
      const pt1 = map.project([nextLon, nextLat]);
      if (!Number.isFinite(pt0.x) || !Number.isFinite(pt0.y) || !Number.isFinite(pt1.x) || !Number.isFinite(pt1.y)) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }

      const sdx = pt1.x - pt0.x;
      const sdy = pt1.y - pt0.y;
      if (sdx * sdx + sdy * sdy > 6400) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }

      if (pt1.x < -16 || pt1.x > cssW + 16 || pt1.y < -16 || pt1.y > cssH + 16) {
        group[i] = spawnParticle(info, activeData, latCache, cfg.minAge, cfg.maxAge);
        continue;
      }

      p.lon = nextLon;
      p.lat = nextLat;

      const bi = speedBucket(sampled.speed, maxSpeed);
      buckets[bi].push(pt0.x, pt0.y, pt1.x, pt1.y);
    }

    particleCtx.lineCap = 'round';
    for (let b = 0; b < BUCKET_COUNT; b += 1) {
      const segs = buckets[b];
      if (!segs.length) continue;
      particleCtx.strokeStyle = colors[b];
      particleCtx.lineWidth = cfg.widthMin + (cfg.widthMax - cfg.widthMin) * (b / (BUCKET_COUNT - 1));
      particleCtx.beginPath();
      for (let k = 0; k < segs.length; k += 4) {
        particleCtx.moveTo(segs[k], segs[k + 1]);
        particleCtx.lineTo(segs[k + 2], segs[k + 3]);
      }
      particleCtx.stroke();
    }
  }

  function tickOnce() {
    if (destroyed || !particleCtx || cssW <= 0 || cssH <= 0 || !isEnabled()) return;
    const prevProj = lastProjectionType;
    const latCache = ensureLattice();
    if (!latCache) return;
    if (latCache.projType !== prevProj) {
      clearParticles();
      resetParticles();
    }
    const dark = isDarkTheme(getTokens());

    tickCount += 1;
    let decay = windVisible && currentsVisible ? 0.956 : currentsVisible ? 0.972 : 0.945;
    if (tickCount % 24 === 0) decay = Math.min(decay, 0.92);
    particleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    particleCtx.save();
    particleCtx.globalCompositeOperation = 'destination-in';
    particleCtx.fillStyle = `rgba(0,0,0,${decay})`;
    particleCtx.fillRect(0, 0, cssW, cssH);
    particleCtx.restore();
    particleCtx.globalCompositeOperation = 'source-over';

    if (currentsVisible && currentsParticles.length) {
      const info = getFieldInfoForLayer('ocean-currents');
      const data = activeRegionsForInfo(info);
      if (data.globalGrid || data.loadedRegions.length) {
        stepParticleGroup(currentsParticles, info, data, latCache, {
          minAge: 90,
          maxAge: 140,
          velPxPerUnit: 3.1,
          maxStepPx: 3.2,
          maxSpeed: CURRENTS_MAX_SPEED,
          widthMin: 1.3,
          widthMax: 2.0,
          colorsDark: CURRENTS_PARTICLE_COLORS_DARK,
          colorsLight: CURRENTS_PARTICLE_COLORS_LIGHT,
        }, dark);
      }
    }

    if (windVisible && windParticles.length) {
      const info = getFieldInfoForLayer('ocean-wind');
      const data = activeRegionsForInfo(info);
      if (data.globalGrid || data.loadedRegions.length) {
        stepParticleGroup(windParticles, info, data, latCache, {
          minAge: 55,
          maxAge: 90,
          velPxPerUnit: 0.24,
          maxStepPx: 7.5,
          maxSpeed: WIND_MAX_SPEED,
          widthMin: 1.0,
          widthMax: 1.55,
          colorsDark: WIND_PARTICLE_COLORS_DARK,
          colorsLight: WIND_PARTICLE_COLORS_LIGHT,
        }, dark);
      }
    }
  }

  function prewarm(ticks = REDUCED_MOTION_TICKS) {
    if (destroyed || !isEnabled() || cssW <= 0 || cssH <= 0) return;
    if (!heatCanvas) mountCanvases();
    tickCount = 0;
    clearParticles();
    resetParticles();
    const n = Math.max(1, Math.min(80, Math.round(ticks)));
    for (let i = 0; i < n; i += 1) {
      tickOnce();
    }
  }

  function stopLoop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function shouldAnimate() {
    if (destroyed || !isEnabled() || isMoving) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (isReducedMotion()) return false;
    return windParticles.length > 0 || currentsParticles.length > 0;
  }

  function frame(now) {
    raf = 0;
    if (!shouldAnimate()) return;
    if (now - lastFrameMs >= 28) {
      lastFrameMs = now;
      tickOnce();
    }
    raf = requestAnimationFrame(frame);
  }

  function ensureLoop() {
    if (destroyed) return;
    if (!isEnabled()) {
      stopLoop();
      return;
    }
    if (isReducedMotion()) {
      stopLoop();
      if (!isMoving && (windParticles.length || currentsParticles.length)) {
        tickCount = 0;
        clearParticles();
        for (let i = 0; i < REDUCED_MOTION_TICKS; i += 1) tickOnce();
      }
      return;
    }
    if (!shouldAnimate()) {
      stopLoop();
      return;
    }
    if (!raf) {
      lastFrameMs = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  /* --------------------------------------------------------------- probe */

  function probeWeather(lon, lat) {
    if (!isEnabled() || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const primaryLayerId = activeHeatmapLayerId();
    const order = [];
    if (primaryLayerId) order.push(primaryLayerId);
    if (windVisible && primaryLayerId !== 'ocean-wind') order.push('ocean-wind');
    if (currentsVisible && primaryLayerId !== 'ocean-currents') order.push('ocean-currents');

    const locale = state.locale || state.defaultLocale || 'zh';
    for (const lid of order) {
      const info = getFieldInfoForLayer(lid);
      if (!info) continue;
      const sampled = sampleField(info, lon, lat);
      if (!sampled) continue;
      const bearing = flowBearingDeg(sampled.u, sampled.v);
      const isCurrents = info.kind === 'currents';
      const formatted = isCurrents
        ? formatCurrentsReadout(sampled.speed, bearing)
        : formatWindReadout(sampled.speed, bearing, locale);
      return {
        active: true,
        layerId: lid,
        kind: info.kind,
        sourceId: info.entry.sourceId || info.fieldKey,
        fieldKey: info.fieldKey,
        regionId: sampled.region?.id || null,
        regionLabel: sampled.region?.label || null,
        resolutionDeg: sampled.grid.resolutionDeg,
        isHighRes: sampled.isHighRes,
        u: Number(sampled.u.toFixed(4)),
        v: Number(sampled.v.toFixed(4)),
        speed: Number(sampled.speed.toFixed(4)),
        bearing: Math.round(bearing),
        cardinal: cardinalDirection(bearing),
        beaufort: isCurrents ? null : beaufortScale(sampled.speed),
        knots: Math.round(sampled.speed * 1.943844),
        cmPerSec: Math.round(sampled.speed * 100),
        sourceTime: sampled.grid.sourceTime || info.entry.global?.sourceTime || '',
        formatted,
      };
    }
    return null;
  }

  function renderProbeEl() {
    const locale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
    if (!pointerProbe) {
      probeArrowSvg.style.display = 'none';
      probeTextEl.textContent = safeUiText(
        locale,
        'windyHint',
        '悬停海面查看实时风速 / 流向',
        'Hover over ocean for live wind / current readout'
      );
      return;
    }
    probeArrowSvg.style.display = '';
    probeArrowSvg.style.transform = `rotate(${pointerProbe.bearing}deg)`;
    const tag = pointerProbe.isHighRes && pointerProbe.regionLabel
      ? localize(pointerProbe.regionLabel, locale, fallbackLocale)
      : '';
    probeTextEl.textContent = tag ? `${pointerProbe.formatted} · ${tag}` : pointerProbe.formatted;
  }

  /* ----------------------------------------------------------------- HUD */

  function updateHud() {
    const enabled = isEnabled();
    hudEl.hidden = !enabled;
    if (!enabled) return;

    const locale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
    const layerId = activeHeatmapLayerId();
    const info = getFieldInfoForLayer(layerId);
    const activeData = info ? activeRegionsForInfo(info) : { globalGrid: null, bestRegion: null };
    const isCurrents = info?.kind === 'currents';

    hudEl.dataset.kind = info?.kind || 'wind';
    hudEl.setAttribute(
      'aria-label',
      isCurrents
        ? safeUiText(locale, 'windyCurrents', '洋流流速场', 'Ocean Currents')
        : safeUiText(locale, 'windyWind', '海面风场', 'Surface Wind')
    );

    sourcesEl.hidden = !windVisible || windSources.length === 0;
    for (const src of windSources) {
      const btn = sourceButtons.get(src.sourceId);
      if (!btn) continue;
      const isActive = src.sourceId === windSourceId;
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      if (src.sourceId === 'gfs') {
        btn.textContent = safeUiText(locale, 'windyGfs', 'GFS 0.25°', 'GFS 0.25°');
      } else if (src.sourceId === 'ascat') {
        btn.textContent = safeUiText(locale, 'windyAscat', 'ASCAT 卫星', 'ASCAT Satellite');
      } else {
        btn.textContent = localize(src.entry.label, locale, fallbackLocale) || src.sourceId.toUpperCase();
      }
    }

    if (activeData.bestRegion) {
      const reg = activeData.bestRegion.region;
      const regName = localize(reg.label, locale, fallbackLocale) || reg.id;
      const hdTag = safeUiText(locale, 'windyHighRes', '高精', 'HD');
      lodEl.textContent = `${regName} ${hdTag}`;
      lodEl.classList.add('is-highres');
    } else {
      const res = activeData.globalGrid?.resolutionDeg ?? info?.entry?.global?.resolutionDeg;
      const globalLabel = safeUiText(locale, 'windyGlobal', '全球', 'Global');
      lodEl.textContent = Number.isFinite(res) ? `${globalLabel} ${res}°` : globalLabel;
      lodEl.classList.remove('is-highres');
    }

    const srcTime = activeData.bestRegion?.grid?.sourceTime ||
      activeData.globalGrid?.sourceTime ||
      info?.entry?.global?.sourceTime ||
      '';
    timeEl.textContent = formatUtcTimestamp(srcTime);
    timeEl.hidden = !timeEl.textContent;

    rampEl.style.background = rampCssGradient(info?.kind || 'wind');
    ticksEl.replaceChildren();
    const ticks = isCurrents ? CURRENTS_TICKS : WIND_TICKS;
    ticks.forEach((val, idx) => {
      const span = document.createElement('span');
      span.textContent = idx === ticks.length - 1 ? `${val} m/s` : String(val);
      ticksEl.appendChild(span);
    });

    renderProbeEl();
  }

  /* ------------------------------------------------------ map event hooks */

  function onMoveStart() {
    if (destroyed || !isEnabled()) return;
    isMoving = true;
    lastPointerEvent = null;
    pointerProbe = null;
    renderProbeEl();
    stopLoop();
    clearParticles();
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      previewTimer = 0;
      if (!destroyed && isEnabled() && isMoving) {
        lattice = null;
        renderHeatmap(HEAT_PREVIEW_SCALE);
      }
    }, 60);
  }

  function onMoveEnd() {
    if (destroyed || !isEnabled()) return;
    isMoving = false;
    if (previewTimer) {
      clearTimeout(previewTimer);
      previewTimer = 0;
    }
    lattice = null;
    updateHud();
    renderHeatmap(HEAT_SCALE);
    resetParticles();
    ensureLoop();
    ensureVisibleFieldsLoaded();
  }

  function onResize() {
    if (destroyed || !isEnabled()) return;
    syncSize();
  }

  function onPointerMove(event) {
    if (destroyed || !isEnabled() || isMoving) return;
    lastPointerEvent = event;
    if (probeRaf) return;
    probeRaf = requestAnimationFrame(() => {
      probeRaf = 0;
      if (destroyed || !isEnabled() || !lastPointerEvent?.lngLat) return;
      const { lng, lat } = lastPointerEvent.lngLat;
      if (!isVisibleOnGlobe(map, lng, lat)) {
        pointerProbe = null;
      } else {
        pointerProbe = probeWeather(normalizeLon(lng), lat);
      }
      renderProbeEl();
    });
  }

  function onPointerLeave() {
    lastPointerEvent = null;
    pointerProbe = null;
    renderProbeEl();
  }

  function onVisibilityChange() {
    if (destroyed) return;
    ensureLoop();
  }

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    map.on?.('movestart', onMoveStart);
    map.on?.('moveend', onMoveEnd);
    map.on?.('resize', onResize);
    map.on?.('mousemove', onPointerMove);
    map.on?.('mouseout', onPointerLeave);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function detachListeners() {
    if (!listenersAttached) return;
    listenersAttached = false;
    map.off?.('movestart', onMoveStart);
    map.off?.('moveend', onMoveEnd);
    map.off?.('resize', onResize);
    map.off?.('mousemove', onPointerMove);
    map.off?.('mouseout', onPointerLeave);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function syncActiveState() {
    const enabled = isEnabled();
    if (!enabled) {
      stopLoop();
      if (previewTimer) {
        clearTimeout(previewTimer);
        previewTimer = 0;
      }
      pointerProbe = null;
      if (heatCanvas) {
        clearHeatmap();
        heatCanvas.hidden = true;
      }
      if (particleCanvas) {
        clearParticles();
        particleCanvas.hidden = true;
      }
      windParticles = [];
      currentsParticles = [];
      updateHud();
      return;
    }

    mountCanvases();
    attachListeners();
    if (heatCanvas) heatCanvas.hidden = false;
    if (particleCanvas) particleCanvas.hidden = false;
    syncSize();
    lattice = null;
    updateHud();
    renderHeatmap(HEAT_SCALE);
    resetParticles();
    ensureLoop();
    ensureVisibleFieldsLoaded();
  }

  /* ---------------------------------------------------------- public API */

  function setLayerVisible(layerId, visible) {
    const next = Boolean(visible);
    if (layerId === 'ocean-wind') {
      if (!windSources.length) return;
      windVisible = next;
      if (next) lastEnabled = 'ocean-wind';
      syncActiveState();
    } else if (layerId === 'ocean-currents') {
      if (!currentsFieldKey) return;
      currentsVisible = next;
      if (next) lastEnabled = 'ocean-currents';
      syncActiveState();
    }
  }

  function setWindSource(sourceId) {
    const target = windSources.find((s) => s.sourceId === sourceId);
    if (!target) return false;
    const changed = windSourceId !== sourceId;
    if (!changed) return true;
    windSourceId = sourceId;
    lastPointerEvent = null;
    pointerProbe = null;
    if (windVisible) lastEnabled = 'ocean-wind';
    if (typeof options.onSourceChange === 'function') options.onSourceChange(sourceId);
    updateHud();
    if (windVisible) {
      clearParticles();
      renderHeatmap(HEAT_SCALE);
      resetParticles();
      ensureLoop();
      ensureVisibleFieldsLoaded();
    }
    return true;
  }

  function setStyle() {
    if (destroyed || !isEnabled()) return;
    clearParticles();
    renderHeatmap(HEAT_SCALE);
    resetParticles();
    ensureLoop();
    updateHud();
  }

  function setLocale() {
    if (destroyed) return;
    updateHud();
  }

  function setProjection() {
    if (destroyed || !isEnabled()) return;
    lattice = null;
    clearParticles();
    renderHeatmap(HEAT_SCALE);
    resetParticles();
    ensureLoop();
    updateHud();
  }

  function getWindyState() {
    const layerId = activeHeatmapLayerId();
    const info = getFieldInfoForLayer(layerId);
    const activeData = info ? activeRegionsForInfo(info) : { globalGrid: null, bestRegion: null };
    return {
      enabled: isEnabled(),
      windVisible,
      currentsVisible,
      activeHeatmap: layerId,
      windSource: windSourceId,
      availableWindSources: windSources.map((s) => s.sourceId),
      activeRegion: activeData.bestRegion?.region?.id || null,
      activeResolutionDeg: activeData.bestRegion?.grid?.resolutionDeg ??
        activeData.globalGrid?.resolutionDeg ??
        info?.entry?.global?.resolutionDeg ??
        null,
      isHighRes: Boolean(activeData.bestRegion),
      sourceTime: activeData.bestRegion?.grid?.sourceTime ||
        activeData.globalGrid?.sourceTime ||
        info?.entry?.global?.sourceTime ||
        '',
      loadedFields: [...gridCache.keys()],
      loadingFields: [...inflight.keys()],
      particleCount: windParticles.length + currentsParticles.length,
      probe: pointerProbe,
      hudHidden: hudEl.hidden,
    };
  }

  async function whenReady() {
    if (destroyed || !isEnabled()) return;
    while (inflight.size) {
      await Promise.allSettled([...inflight.values()]);
    }
    await pendingSync;
    if (!destroyed && isEnabled() && needsHeatRender) {
      renderHeatmap(HEAT_SCALE);
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoop();
    detachListeners();
    if (previewTimer) clearTimeout(previewTimer);
    if (probeRaf) cancelAnimationFrame(probeRaf);
    resizeObserver?.disconnect();
    heatCanvas?.remove();
    particleCanvas?.remove();
    hudEl.remove();
    gridCache.clear();
    inflight.clear();
  }

  // Only mount/fetch immediately if one of the layers started visible.
  if (isEnabled()) {
    syncActiveState();
  }

  return {
    setLayerVisible,
    setWindSource,
    probeWeather,
    getWindyState,
    setStyle,
    setLocale,
    setProjection,
    prewarm,
    whenReady,
    destroy,
  };
}
