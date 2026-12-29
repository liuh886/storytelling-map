/*
 * Dynamic bathymetry DEM colorizer, OKLab LUT shader, Sobel seabed hillshade,
 * anti-aliased isobath contours, and raised-cosine regional edge feathering.
 *
 * Accepts either:
 *   1. Single-channel grayscale depth DEM WebPs (R = G = B = sqrt(-d/5556)*255,
 *      A = ocean mask with optional edge feathering), OR
 *   2. Legacy pre-baked RGB bathymetry WebPs rendered with BATHY_DEPTH_STOPS,
 *      automatically inverted back onto the depth curve + residual hillshade.
 *
 * Renders offscreen via a single shared WebGL1 context (no extensions needed)
 * with a pure-JS Canvas2D fallback, then uploads the finished HTMLCanvasElement
 * through MapLibre's ImageSource.updateImage({ image: canvas, coordinates })
 * while preserving source.options.url.
 */

const MAX_DEPTH_M = 5556;
const MERCATOR_MAX_LAT = 85.051129;
const CACHE_LIMIT = 6;
const FEATHER_MARGIN_PX = 32;
const DEM_CHANNEL_TOLERANCE = 3;
const DEM_SAMPLE_TARGET = 2048;

export const BATHY_DEPTH_STOPS = Object.freeze([
  [0, '#e9f5f2'],
  [3, '#cdebf0'],
  [10, '#a2dae8'],
  [25, '#74c2dd'],
  [60, '#4aa1cb'],
  [150, '#3182b5'],
  [400, '#23629b'],
  [1000, '#1b4c82'],
  [2500, '#15376a'],
  [5556, '#0d2248'],
]);

// Standardized isobath contour depths (~10m, 50m, 200m, 1000m, 2500m).
const ISOBATH_DEPTHS_M = [10, 50, 200, 1000, 2500];
const ISOBATH_LEVELS_U = ISOBATH_DEPTHS_M.map((d) => Math.sqrt(d / MAX_DEPTH_M));
const ISOBATH_WEIGHTS = [0.72, 0.84, 1.0, 0.9, 0.85];
const MAX_CUSTOM_ISOBATHS = 10;
const DARK_STYLES = new Set(['ocean-dark', 'night', 'cobalt', 'blueprint']);

function normalizeCustomLevelsU(depthsM) {
  if (!Array.isArray(depthsM) || !depthsM.length) return [];
  const out = [];
  for (const d of depthsM) {
    if (!Number.isFinite(d) || d <= 0) continue;
    out.push(Math.sqrt(Math.min(d, MAX_DEPTH_M) / MAX_DEPTH_M));
    if (out.length >= MAX_CUSTOM_ISOBATHS) break;
  }
  return out;
}

function customIsobathHex(styleId) {
  return DARK_STYLES.has(styleId) ? '#fbbf24' : '#b45309';
}

// Normalized u stop positions emphasizing shelf/slope legibility.
const PALETTE_U_STOPS = [0.0, 0.08, 0.22, 0.42, 0.68, 1.0];

export const BATHY_PALETTES = Object.freeze({
  silk: {
    colors: ['#eef4ee', '#cce1da', '#a1c6c4', '#7eaab0', '#5a8793', '#3b6978'],
    isobathColor: '#3a3225',
    isobathOpacity: 0.2,
    isobathWidth: 0.7,
    shadeStrength: 0.14,
  },
  neutral: {
    colors: ['#f1f4f6', '#cbd8e0', '#a1b8c7', '#7998ab', '#55758b', '#36556b'],
    isobathColor: '#253947',
    isobathOpacity: 0.18,
    isobathWidth: 0.68,
    shadeStrength: 0.13,
  },
  'ocean-dark': {
    colors: ['#3fa8c4', '#2a84ac', '#1b5f8c', '#124470', '#0c2f56', '#041122'],
    isobathColor: '#59dcf2',
    isobathOpacity: 0.24,
    isobathWidth: 0.78,
    shadeStrength: 0.18,
  },
  'ocean-light': {
    colors: ['#ecf6fa', '#b9e1ee', '#8cc8dd', '#63b0ce', '#3c8aae', '#21668d'],
    isobathColor: '#195477',
    isobathOpacity: 0.19,
    isobathWidth: 0.7,
    shadeStrength: 0.14,
  },
  'atlas-warm': {
    colors: ['#ecf2ee', '#c4dce0', '#97becb', '#6fa1b2', '#497e94', '#285d75'],
    isobathColor: '#1f495d',
    isobathOpacity: 0.2,
    isobathWidth: 0.7,
    shadeStrength: 0.14,
  },
  'atlas-coast': {
    colors: ['#ebf4f7', '#badce8', '#89c0d4', '#5ea3bf', '#3a7c9c', '#1e5879'],
    isobathColor: '#164663',
    isobathOpacity: 0.21,
    isobathWidth: 0.72,
    shadeStrength: 0.15,
  },
  blueprint: {
    colors: ['#144a75', '#103c63', '#0c3052', '#082441', '#061930', '#030e1c'],
    isobathColor: '#46d9f5',
    isobathOpacity: 0.52,
    isobathWidth: 0.85,
    shadeStrength: 0.16,
  },
  terrain: {
    colors: ['#e7eeea', '#bed2cf', '#94b5b5', '#6f999d', '#4d7a81', '#2f5d66'],
    isobathColor: '#254a52',
    isobathOpacity: 0.2,
    isobathWidth: 0.7,
    shadeStrength: 0.16,
  },
  mono: {
    colors: ['#f2f3f4', '#d4d8dc', '#b4bcc2', '#949ca3', '#6d767f', '#4a535c'],
    isobathColor: '#2c3237',
    isobathOpacity: 0.28,
    isobathWidth: 0.65,
    shadeStrength: 0.15,
  },
});

/* ----------------------------------------------------------- color math */

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  const num = Number.parseInt(clean, 16);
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

const lutCache = new Map();

export function resolveBathymetryPalette(styleId) {
  return BATHY_PALETTES[styleId] || BATHY_PALETTES['ocean-dark'];
}

/** Build a 256-entry OKLab-interpolated RGBA LUT for a style ID. */
export function buildPaletteLut(styleId) {
  const key = BATHY_PALETTES[styleId] ? styleId : 'ocean-dark';
  const cached = lutCache.get(key);
  if (cached) return cached;
  const palette = BATHY_PALETTES[key];
  const labs = palette.colors.map((hex) => rgbToOklab(hexToRgb(hex)));
  const stops = PALETTE_U_STOPS;
  const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i += 1) {
    const u = i / 255;
    let s = 0;
    while (s < stops.length - 2 && u > stops[s + 1]) s += 1;
    const span = Math.max(1e-6, stops[s + 1] - stops[s]);
    const t = Math.max(0, Math.min(1, (u - stops[s]) / span));
    const a = labs[s];
    const b = labs[s + 1];
    const [r, g, bl] = oklabToRgb([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ]);
    const o = i * 4;
    lut[o] = r;
    lut[o + 1] = g;
    lut[o + 2] = bl;
    lut[o + 3] = 255;
  }
  lutCache.set(key, lut);
  return lut;
}

/* ------------------------------------------------------ layer detection */

const EXCLUDED_RASTER_RE = /night[-_]?light|shallow|heat[-_]?flow/;
const BATHY_TOKEN_RE = /(^|[-_/])bathymetry([-_/.]|$)/;

/** Return true only for bathymetry raster layers (excludes night-lights, shallow masks, heat flow). */
export function isBathymetryLayer(layer) {
  if (!layer || layer.recipe !== 'raster') return false;
  const id = String(layer.id || '').toLowerCase();
  const dataset = String(layer.data?.dataset || '').toLowerCase();
  const image = String(layer.render?.image || '').toLowerCase();
  if (EXCLUDED_RASTER_RE.test(id) || EXCLUDED_RASTER_RE.test(dataset) || EXCLUDED_RASTER_RE.test(image)) {
    return false;
  }
  return BATHY_TOKEN_RE.test(id) || BATHY_TOKEN_RE.test(dataset) || BATHY_TOKEN_RE.test(image);
}

/* -------------------------------------------------------- depth decoding */

// Precompute piecewise curve segments in RGB space for exact 2x2 shaded inversion.
const LEGACY_U = BATHY_DEPTH_STOPS.map(([d]) => Math.sqrt(d / MAX_DEPTH_M));
const LEGACY_RGB = BATHY_DEPTH_STOPS.map(([, hex]) => hexToRgb(hex));
const LEGACY_SEGMENTS = [];
for (let k = 0; k < LEGACY_RGB.length - 1; k += 1) {
  const p0 = LEGACY_RGB[k];
  const p1 = LEGACY_RGB[k + 1];
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const g00 = p0[0] * p0[0] + p0[1] * p0[1] + p0[2] * p0[2];
  const g01 = p0[0] * dx + p0[1] * dy + p0[2] * dz;
  const g11 = dx * dx + dy * dy + dz * dz;
  const det = Math.max(1e-6, g00 * g11 - g01 * g01);
  LEGACY_SEGMENTS.push({
    r0: p0[0], g0: p0[1], b0: p0[2],
    dx, dy, dz,
    g00, g01, g11,
    invDet: 1.0 / det,
    u0: LEGACY_U[k],
    du: LEGACY_U[k + 1] - LEGACY_U[k],
  });
}

function projectRgbToLegacyDepth(r, g, b) {
  let bestErr = Infinity;
  let bestU = 0;
  let bestFactor = 1.0;
  for (let k = 0; k < LEGACY_SEGMENTS.length; k += 1) {
    const seg = LEGACY_SEGMENTS[k];
    // Solve 2x2 least squares in (a, b) = (f, f*t) for min ||c - (a*p0 + b*d)||^2.
    const r0 = r * seg.r0 + g * seg.g0 + b * seg.b0;
    const r1 = r * seg.dx + g * seg.dy + b * seg.dz;
    const a = (seg.g11 * r0 - seg.g01 * r1) * seg.invDet;
    const bCoeff = (-seg.g01 * r0 + seg.g00 * r1) * seg.invDet;
    let f = a < 0.9 ? 0.9 : a > 1.08 ? 1.08 : a;
    let t = bCoeff / f;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const pr = seg.r0 + seg.dx * t;
    const pg = seg.g0 + seg.dy * t;
    const pb = seg.b0 + seg.dz * t;
    const pDot = pr * pr + pg * pg + pb * pb;
    if (pDot > 1e-6) {
      f = (r * pr + g * pg + b * pb) / pDot;
      if (f < 0.9) f = 0.9;
      else if (f > 1.08) f = 1.08;
    }
    const cr = pr * f > 255 ? 255 : pr * f;
    const cg = pg * f > 255 ? 255 : pg * f;
    const cb = pb * f > 255 ? 255 : pb * f;
    const er = r - cr;
    const eg = g - cg;
    const eb = b - cb;
    const err = er * er + eg * eg + eb * eb;
    if (err < bestErr) {
      bestErr = err;
      bestU = seg.u0 + seg.du * t;
      bestFactor = f;
    }
  }
  const shade = (bestFactor - 0.9) / 0.18;
  return [
    Math.max(0, Math.min(1, bestU)),
    Math.max(0, Math.min(1, shade)),
  ];
}

/** Detect whether RGBA pixels encode a single-channel grayscale depth DEM. */
export function detectDepthDem(rgba) {
  const pixelCount = rgba.length >> 2;
  if (pixelCount === 0) return false;
  const step = Math.max(1, Math.floor(pixelCount / (DEM_SAMPLE_TARGET * 2)));
  let checked = 0;
  let gray = 0;
  for (let i = 0; i < pixelCount && checked < DEM_SAMPLE_TARGET; i += step) {
    const o = i * 4;
    if (rgba[o + 3] < 128) continue;
    checked += 1;
    const drg = Math.abs(rgba[o] - rgba[o + 1]);
    const dgb = Math.abs(rgba[o + 1] - rgba[o + 2]);
    if (drg <= DEM_CHANNEL_TOLERANCE && dgb <= DEM_CHANNEL_TOLERANCE) gray += 1;
  }
  if (checked === 0) return true;
  return gray / checked >= 0.98;
}

function detectBakedEdgeFeather(rgba, width, height) {
  if (width < 4 || height < 4) return false;
  let oceanEdge = 0;
  let partialEdge = 0;
  const inspect = (x, y) => {
    const a = rgba[(y * width + x) * 4 + 3];
    if (a > 0) {
      oceanEdge += 1;
      if (a < 245) partialEdge += 1;
    }
  };
  const stepX = Math.max(1, Math.floor(width / 128));
  const stepY = Math.max(1, Math.floor(height / 128));
  for (let x = 0; x < width; x += stepX) {
    inspect(x, 0);
    inspect(x, 1);
    inspect(x, height - 1);
    inspect(x, height - 2);
  }
  for (let y = 0; y < height; y += stepY) {
    inspect(0, y);
    inspect(1, y);
    inspect(width - 1, y);
    inspect(width - 2, y);
  }
  return oceanEdge > 0 && partialEdge / oceanEdge >= 0.5;
}

/**
 * Decode RGBA image pixels into packed Uint8Array (R=depth_u8, G=shade_u8, B=alpha_u8, A=255).
 * Auto-detects single-channel depth DEM vs legacy pre-baked RGB bathymetry.
 */
export function decodeDepthFromRgba(rgba, width, height) {
  const isDem = detectDepthDem(rgba);
  const hasBakedFeather = detectBakedEdgeFeather(rgba, width, height);
  const count = width * height;
  const packed = new Uint8Array(count * 4);
  if (isDem) {
    for (let i = 0; i < count; i += 1) {
      const o = i * 4;
      const a = rgba[o + 3];
      if (a === 0) {
        packed[o + 3] = 255;
        continue;
      }
      packed[o] = rgba[o];
      packed[o + 1] = 128;
      packed[o + 2] = a;
      packed[o + 3] = 255;
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const o = i * 4;
      const a = rgba[o + 3];
      if (a === 0) {
        packed[o + 3] = 255;
        continue;
      }
      const [u, shade] = projectRgbToLegacyDepth(rgba[o], rgba[o + 1], rgba[o + 2]);
      packed[o] = Math.round(u * 255);
      packed[o + 1] = Math.round(shade * 255);
      packed[o + 2] = a;
      packed[o + 3] = 255;
    }
  }
  return { width, height, packed, isDem, hasBakedFeather };
}

function isRegionalBounds(bounds) {
  if (!Array.isArray(bounds) || bounds.length < 4) return false;
  const [west, south, east, north] = bounds;
  return (east - west) < 350 || (north - south) < 120;
}

function shouldApplyFeather(decoded, bounds) {
  return isRegionalBounds(bounds) && !decoded.hasBakedFeather;
}

function edgeFeatherFactor(x, y, width, height, marginPx) {
  if (marginPx <= 0) return 1;
  const mx = Math.min(marginPx, Math.floor(width / 2));
  const my = Math.min(marginPx, Math.floor(height / 2));
  let f = 1;
  if (mx > 0) {
    const dx = Math.min(x + 0.5, width - x - 0.5);
    if (dx < mx) f *= 0.5 * (1 - Math.cos((Math.PI * dx) / mx));
  }
  if (my > 0) {
    const dy = Math.min(y + 0.5, height - y - 0.5);
    if (dy < my) f *= 0.5 * (1 - Math.cos((Math.PI * dy) / my));
  }
  return f;
}

/* ----------------------------------------------------------- LRU caches */

function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const value = map.get(key);
  map.delete(key);
  map.set(key, value);
  return value;
}

function lruSet(map, key, value, limit = CACHE_LIMIT) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

const depthCache = new Map();
const inflightDepth = new Map();
const outputCache = new Map();

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Bathymetry image failed to load: ${url}`));
    img.src = url;
  });
}

async function fetchDecodedDepth(url) {
  const cached = lruGet(depthCache, url);
  if (cached) return cached;
  if (inflightDepth.has(url)) return inflightDepth.get(url);
  const task = (async () => {
    const img = await loadImageElement(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error(`Bathymetry image has zero size: ${url}`);
    const scratch = document.createElement('canvas');
    scratch.width = width;
    scratch.height = height;
    const ctx2d = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) throw new Error('2D canvas unavailable for bathymetry decode');
    ctx2d.drawImage(img, 0, 0);
    const imageData = ctx2d.getImageData(0, 0, width, height);
    const decoded = decodeDepthFromRgba(imageData.data, width, height);
    lruSet(depthCache, url, decoded, CACHE_LIMIT);
    return decoded;
  })().finally(() => {
    inflightDepth.delete(url);
  });
  inflightDepth.set(url, task);
  return task;
}

/* ----------------------------------------------------- WebGL1 fast path */

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_data;
uniform sampler2D u_lut;
uniform vec2 u_texel;
uniform vec2 u_size;
uniform vec3 u_isoColor;
uniform float u_isoOpacity;
uniform float u_isoWidth;
uniform float u_shadeStrength;
uniform float u_featherPx;
uniform float u_isDem;
uniform float u_customLevels[10];
uniform int u_customCount;
uniform vec3 u_customColor;
uniform float u_customOpacity;
uniform float u_customWidth;

float sampleDepth(vec2 uv, float fallbackU) {
  vec4 s = texture2D(u_data, clamp(uv, vec2(0.0), vec2(1.0)));
  return s.b < 0.25 ? fallbackU : s.r;
}

void main() {
  vec4 c = texture2D(u_data, v_uv);
  float alpha = c.b;
  if (alpha <= 0.002) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float u = c.r;
  vec2 tx = vec2(u_texel.x, 0.0);
  vec2 ty = vec2(0.0, u_texel.y);

  // Neighbor depths with land clamping to prevent dark coastal halos.
  float tl = sampleDepth(v_uv - tx - ty, u);
  float t  = sampleDepth(v_uv - ty, u);
  float tr = sampleDepth(v_uv + tx - ty, u);
  float l  = sampleDepth(v_uv - tx, u);
  float r  = sampleDepth(v_uv + tx, u);
  float bl = sampleDepth(v_uv - tx + ty, u);
  float b  = sampleDepth(v_uv + ty, u);
  float br = sampleDepth(v_uv + tx + ty, u);

  float dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
  float dy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
  float grad = length(vec2(dx, dy)) * 0.125;

  // 3x3 tent-smoothed depth eliminates 8-bit plateau stair-stepping on flat shelves.
  float uSmooth = (4.0 * u + 2.0 * (t + b + l + r) + (tl + tr + bl + br)) * 0.0625;

  // NW directional seabed hillshade blended subtly with legacy residual shade.
  // Because u increases with depth (opposite of elevation), slopes facing NW
  // (deeper to the east/south) have positive dx and dy.
  float nw = clamp((dx + dy) * 2.4, -1.0, 1.0);
  float legacyBias = (1.0 - u_isDem) * (c.g - 0.5) * 0.08;
  float shadeFactor = clamp(1.0 + nw * u_shadeStrength + legacyBias, 0.78, 1.2);

  vec3 base = texture2D(u_lut, vec2(clamp(uSmooth, 0.0, 1.0), 0.5)).rgb * shadeFactor;

  // Anti-aliased isobath contours at 10m, 50m, 200m, 1000m, 2500m.
  float gradFade = smoothstep(0.0005, 0.0022, grad);
  float iso = 0.0;
  float gSafe = max(grad, 0.0006);
  float lw = u_isoWidth;
  iso = max(iso, 0.72 * (1.0 - smoothstep(lw - 0.55, lw + 0.55, abs(uSmooth - ${ISOBATH_LEVELS_U[0].toFixed(6)}) / gSafe)));
  iso = max(iso, 0.84 * (1.0 - smoothstep(lw - 0.55, lw + 0.55, abs(uSmooth - ${ISOBATH_LEVELS_U[1].toFixed(6)}) / gSafe)));
  iso = max(iso, 1.00 * (1.0 - smoothstep(lw - 0.55, lw + 0.55, abs(uSmooth - ${ISOBATH_LEVELS_U[2].toFixed(6)}) / gSafe)));
  iso = max(iso, 0.90 * (1.0 - smoothstep(lw - 0.55, lw + 0.55, abs(uSmooth - ${ISOBATH_LEVELS_U[3].toFixed(6)}) / gSafe)));
  iso = max(iso, 0.85 * (1.0 - smoothstep(lw - 0.55, lw + 0.55, abs(uSmooth - ${ISOBATH_LEVELS_U[4].toFixed(6)}) / gSafe)));
  iso *= u_isoOpacity * gradFade;

  vec3 rgb = clamp(mix(base, u_isoColor, iso), 0.0, 1.0);

  // Bold user-selected custom isobaths (up to 10 depths).
  if (u_customCount > 0 && gradFade > 0.0) {
    float cIso = 0.0;
    float clw = u_customWidth;
    for (int k = 0; k < 10; k++) {
      if (k >= u_customCount) break;
      float hit = 1.0 - smoothstep(clw - 0.65, clw + 0.65, abs(uSmooth - u_customLevels[k]) / gSafe);
      cIso = max(cIso, hit);
    }
    cIso *= u_customOpacity * gradFade;
    rgb = clamp(mix(rgb, u_customColor, cIso), 0.0, 1.0);
  }

  if (u_featherPx > 0.0) {
    vec2 px = v_uv * u_size;
    float mx = min(u_featherPx, floor(u_size.x * 0.5));
    float my = min(u_featherPx, floor(u_size.y * 0.5));
    if (mx > 0.0) {
      float ex = min(px.x, u_size.x - px.x);
      if (ex < mx) alpha *= 0.5 * (1.0 - cos(3.14159265 * ex / mx));
    }
    if (my > 0.0) {
      float ey = min(px.y, u_size.y - px.y);
      if (ey < my) alpha *= 0.5 * (1.0 - cos(3.14159265 * ey / my));
    }
  }

  // Output premultiplied RGBA to match WebGL canvas default & MapLibre texSubImage2D.
  gl_FragColor = vec4(rgb * alpha, alpha);
}
`;

let glSingleton = null;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[atlas] bathymetry shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function getGlRenderer() {
  if (glSingleton === false) return null;
  if (glSingleton) {
    if (glSingleton.gl.isContextLost?.()) {
      glSingleton = null;
    } else {
      return glSingleton;
    }
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) {
      glSingleton = false;
      return null;
    }
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      glSingleton = false;
      return null;
    }
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[atlas] bathymetry shader link failed:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      glSingleton = false;
      return null;
    }
    gl.useProgram(program);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const dataTex = gl.createTexture();
    const lutTex = gl.createTexture();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uniforms = {
      data: gl.getUniformLocation(program, 'u_data'),
      lut: gl.getUniformLocation(program, 'u_lut'),
      texel: gl.getUniformLocation(program, 'u_texel'),
      size: gl.getUniformLocation(program, 'u_size'),
      isoColor: gl.getUniformLocation(program, 'u_isoColor'),
      isoOpacity: gl.getUniformLocation(program, 'u_isoOpacity'),
      isoWidth: gl.getUniformLocation(program, 'u_isoWidth'),
      shadeStrength: gl.getUniformLocation(program, 'u_shadeStrength'),
      featherPx: gl.getUniformLocation(program, 'u_featherPx'),
      isDem: gl.getUniformLocation(program, 'u_isDem'),
      customLevels: gl.getUniformLocation(program, 'u_customLevels'),
      customCount: gl.getUniformLocation(program, 'u_customCount'),
      customColor: gl.getUniformLocation(program, 'u_customColor'),
      customOpacity: gl.getUniformLocation(program, 'u_customOpacity'),
      customWidth: gl.getUniformLocation(program, 'u_customWidth'),
    };
    gl.uniform1i(uniforms.data, 0);
    gl.uniform1i(uniforms.lut, 1);

    glSingleton = {
      canvas,
      gl,
      program,
      dataTex,
      lutTex,
      uniforms,
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096,
      uploadedDecoded: null,
      uploadedLutStyle: null,
    };
    return glSingleton;
  } catch {
    glSingleton = false;
    return null;
  }
}

function renderWithWebGL(decoded, styleId, featherPx, customDepthsM = []) {
  const renderer = getGlRenderer();
  if (!renderer) return null;
  const { width, height } = decoded;
  if (width > renderer.maxTextureSize || height > renderer.maxTextureSize) return null;
  const { gl, canvas, uniforms, dataTex, lutTex } = renderer;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  gl.viewport(0, 0, width, height);
  gl.useProgram(renderer.program);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, dataTex);
  if (renderer.uploadedDecoded !== decoded) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, decoded.packed);
    renderer.uploadedDecoded = decoded;
  }

  const lutKey = BATHY_PALETTES[styleId] ? styleId : 'ocean-dark';
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  if (renderer.uploadedLutStyle !== lutKey) {
    const lut = buildPaletteLut(lutKey);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    renderer.uploadedLutStyle = lutKey;
  }

  const palette = resolveBathymetryPalette(lutKey);
  const [ir, ig, ib] = hexToRgb(palette.isobathColor);
  gl.uniform2f(uniforms.texel, 1 / width, 1 / height);
  gl.uniform2f(uniforms.size, width, height);
  gl.uniform3f(uniforms.isoColor, ir / 255, ig / 255, ib / 255);
  gl.uniform1f(uniforms.isoOpacity, palette.isobathOpacity);
  gl.uniform1f(uniforms.isoWidth, palette.isobathWidth);
  gl.uniform1f(uniforms.shadeStrength, palette.shadeStrength);
  gl.uniform1f(uniforms.featherPx, featherPx);
  gl.uniform1f(uniforms.isDem, decoded.isDem ? 1.0 : 0.0);

  const customLevelsU = normalizeCustomLevelsU(customDepthsM);
  const paddedLevels = new Float32Array(MAX_CUSTOM_ISOBATHS);
  for (let k = 0; k < customLevelsU.length; k += 1) paddedLevels[k] = customLevelsU[k];
  const [cr, cg, cb] = hexToRgb(customIsobathHex(lutKey));
  gl.uniform1fv(uniforms.customLevels, paddedLevels);
  gl.uniform1i(uniforms.customCount, customLevelsU.length);
  gl.uniform3f(uniforms.customColor, cr / 255, cg / 255, cb / 255);
  gl.uniform1f(uniforms.customOpacity, 0.88);
  gl.uniform1f(uniforms.customWidth, Math.max(palette.isobathWidth * 2.4, 1.85));

  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx2d = out.getContext('2d');
  if (!ctx2d) return null;
  ctx2d.drawImage(canvas, 0, 0);
  return out;
}

/* ----------------------------------------------------- Canvas2D fallback */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Pure typed-array bathymetry colorizer (used when WebGL is unavailable and for tests). */
export function renderBathymetryPixelsCpu(decoded, styleId, featherPx = 0, customDepthsM = []) {
  const { width, height, packed, isDem } = decoded;
  const palette = resolveBathymetryPalette(styleId);
  const lut = buildPaletteLut(styleId);
  const [ir, ig, ib] = hexToRgb(palette.isobathColor);
  const customLevelsU = normalizeCustomLevelsU(customDepthsM);
  const [cr, cg, cb] = hexToRgb(customIsobathHex(styleId));
  const out = new Uint8ClampedArray(width * height * 4);
  const sampleU = (x, y, fallback) => {
    const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
    const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
    const o = (cy * width + cx) * 4;
    return packed[o + 2] < 64 ? fallback : packed[o] / 255;
  };
  const lw = palette.isobathWidth;
  const clw = Math.max(lw * 2.4, 1.85);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      let alpha = packed[o + 2] / 255;
      if (alpha <= 0.002) continue;
      const u = packed[o] / 255;
      const tl = sampleU(x - 1, y - 1, u);
      const t = sampleU(x, y - 1, u);
      const tr = sampleU(x + 1, y - 1, u);
      const l = sampleU(x - 1, y, u);
      const r = sampleU(x + 1, y, u);
      const bl = sampleU(x - 1, y + 1, u);
      const b = sampleU(x, y + 1, u);
      const br = sampleU(x + 1, y + 1, u);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const grad = Math.hypot(dx, dy) * 0.125;
      const uSmooth = (4 * u + 2 * (t + b + l + r) + (tl + tr + bl + br)) * 0.0625;
      const nw = Math.max(-1, Math.min(1, (dx + dy) * 2.4));
      const legacyBias = isDem ? 0 : ((packed[o + 1] / 255) - 0.5) * 0.08;
      const shadeFactor = Math.max(0.78, Math.min(1.2, 1 + nw * palette.shadeStrength + legacyBias));
      const lutIdx = Math.max(0, Math.min(255, Math.round(uSmooth * 255)));
      const lo = lutIdx * 4;
      let rr = lut[lo] * shadeFactor;
      let gg = lut[lo + 1] * shadeFactor;
      let bb = lut[lo + 2] * shadeFactor;
      const gradFade = smoothstep(0.0005, 0.0022, grad);
      if (gradFade > 0) {
        const gSafe = Math.max(grad, 0.0006);
        let iso = 0;
        for (let k = 0; k < ISOBATH_LEVELS_U.length; k += 1) {
          const hit = ISOBATH_WEIGHTS[k] * (1 - smoothstep(lw - 0.55, lw + 0.55, Math.abs(uSmooth - ISOBATH_LEVELS_U[k]) / gSafe));
          if (hit > iso) iso = hit;
        }
        iso *= palette.isobathOpacity * gradFade;
        if (iso > 0) {
          rr = rr + (ir - rr) * iso;
          gg = gg + (ig - gg) * iso;
          bb = bb + (ib - bb) * iso;
        }
        if (customLevelsU.length > 0) {
          let cIso = 0;
          for (let k = 0; k < customLevelsU.length; k += 1) {
            const hit = 1 - smoothstep(clw - 0.65, clw + 0.65, Math.abs(uSmooth - customLevelsU[k]) / gSafe);
            if (hit > cIso) cIso = hit;
          }
          cIso *= 0.88 * gradFade;
          if (cIso > 0) {
            rr = rr + (cr - rr) * cIso;
            gg = gg + (cg - gg) * cIso;
            bb = bb + (cb - bb) * cIso;
          }
        }
      }
      if (featherPx > 0) alpha *= edgeFeatherFactor(x, y, width, height, featherPx);
      out[o] = rr < 0 ? 0 : rr > 255 ? 255 : Math.round(rr);
      out[o + 1] = gg < 0 ? 0 : gg > 255 ? 255 : Math.round(gg);
      out[o + 2] = bb < 0 ? 0 : bb > 255 ? 255 : Math.round(bb);
      out[o + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  return out;
}

function renderWithCanvas2D(decoded, styleId, featherPx, customDepthsM = []) {
  const { width, height } = decoded;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx2d = out.getContext('2d');
  if (!ctx2d) throw new Error('Canvas2D unavailable for bathymetry render');
  const pixels = renderBathymetryPixelsCpu(decoded, styleId, featherPx, customDepthsM);
  ctx2d.putImageData(new ImageData(pixels, width, height), 0, 0);
  return out;
}

function renderBathymetryCanvas(url, decoded, styleId, bounds, customDepthsM = []) {
  const featherPx = shouldApplyFeather(decoded, bounds) ? FEATHER_MARGIN_PX : 0;
  const customKey = Array.isArray(customDepthsM) && customDepthsM.length ? customDepthsM.join(',') : '';
  const cacheKey = `${url}::${styleId}::${featherPx}::${customKey}`;
  const cached = lruGet(outputCache, cacheKey);
  if (cached) return cached;
  const canvas =
    renderWithWebGL(decoded, styleId, featherPx, customDepthsM) ||
    renderWithCanvas2D(decoded, styleId, featherPx, customDepthsM);
  lruSet(outputCache, cacheKey, canvas, CACHE_LIMIT);
  return canvas;
}

/* ----------------------------------------------------------- controller */

function defaultCoordinates(bounds) {
  if (!Array.isArray(bounds) || bounds.length < 4) return undefined;
  const [west, rawSouth, east, rawNorth] = bounds;
  const south = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, rawSouth));
  const north = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, rawNorth));
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

function syncSourceUrl(source, url) {
  if (!source || !url) return;
  if (source.options && typeof source.options === 'object') {
    source.options.url = url;
  }
  source.url = url;
}

/**
 * Create a dynamic bathymetry controller bound to a MapLibre ImageSource.
 * Keeps source.options.url pointing at the original .webp URL while uploading
 * LUT-colorized canvases via source.updateImage({ image: canvas, coordinates }).
 */
export function createBathymetryController(map, layer, sourceId, initialStyleId = 'ocean-dark', opts = {}) {
  let activeStyle = BATHY_PALETTES[initialStyleId] ? initialStyleId : 'ocean-dark';
  let customDepthsM = Array.isArray(opts.initialCustomIsobaths) ? [...opts.initialCustomIsobaths] : [];
  let currentUrl = null;
  let currentBounds = layer?.render?.bounds || null;
  let currentCoords = null;
  let lastDecoded = null;
  let generation = 0;
  let destroyed = false;
  let readyPromise = Promise.resolve();
  const onDecodedReady = typeof opts.onDecodedReady === 'function' ? opts.onDecodedReady : null;

  function runUpdate(url, bounds, coords, styleId, depthsM, gen) {
    const task = (async () => {
      const decoded = await fetchDecodedDepth(url);
      if (destroyed || gen !== generation) return;
      lastDecoded = decoded;
      if (onDecodedReady) {
        try {
          onDecodedReady(decoded, bounds, url);
        } catch (err) {
          console.warn('[atlas] bathymetry onDecodedReady error', err);
        }
      }
      const source = map.getSource(sourceId);
      if (!source || typeof source.updateImage !== 'function') return;
      const canvas = renderBathymetryCanvas(url, decoded, styleId, bounds, depthsM);
      if (destroyed || gen !== generation) return;
      const updatePayload = coords ? { image: canvas, coordinates: coords } : { image: canvas };
      source.updateImage(updatePayload);
      // Preserve the original .webp URL on source.options.url for projection checks & serialize().
      syncSourceUrl(source, url);
      if (typeof map.triggerRepaint === 'function') map.triggerRepaint();
    })();
    readyPromise = task;
    return task;
  }

  return {
    layerId: layer?.id || sourceId,
    setStyle(styleId) {
      if (destroyed) return Promise.resolve();
      const next = BATHY_PALETTES[styleId] ? styleId : 'ocean-dark';
      if (next === activeStyle && currentUrl) return readyPromise;
      activeStyle = next;
      if (!currentUrl) return Promise.resolve();
      generation += 1;
      const gen = generation;
      return runUpdate(currentUrl, currentBounds, currentCoords, activeStyle, customDepthsM, gen).catch((error) => {
        if (!destroyed && gen === generation) {
          console.warn(`[atlas] bathymetry style update failed for ${layer?.id || sourceId}`, error);
        }
      });
    },
    setCustomIsobaths(depthsM) {
      if (destroyed) return Promise.resolve();
      const next = Array.isArray(depthsM) ? depthsM.filter((d) => Number.isFinite(d) && d > 0) : [];
      const same = next.length === customDepthsM.length && next.every((v, i) => v === customDepthsM[i]);
      if (same) return readyPromise;
      customDepthsM = next;
      if (!currentUrl) return Promise.resolve();
      generation += 1;
      const gen = generation;
      return runUpdate(currentUrl, currentBounds, currentCoords, activeStyle, customDepthsM, gen).catch((error) => {
        if (!destroyed && gen === generation) {
          console.warn(`[atlas] bathymetry custom isobath update failed for ${layer?.id || sourceId}`, error);
        }
      });
    },
    getLastDecoded: () => (lastDecoded ? { decoded: lastDecoded, bounds: currentBounds, url: currentUrl } : null),
    refreshUrl(url, bounds, coordinates) {
      if (destroyed || !url) return Promise.resolve();
      currentUrl = url;
      if (bounds) currentBounds = bounds;
      currentCoords = coordinates || defaultCoordinates(currentBounds);
      const source = map.getSource(sourceId);
      syncSourceUrl(source, url);
      generation += 1;
      const gen = generation;
      return runUpdate(currentUrl, currentBounds, currentCoords, activeStyle, customDepthsM, gen);
    },
    whenReady() {
      return readyPromise;
    },
    destroy() {
      destroyed = true;
      generation += 1;
      currentUrl = null;
      currentCoords = null;
      lastDecoded = null;
    },
  };
}
