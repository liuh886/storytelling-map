/*
 * Hand-painted map markers — cities, armies and side-line people.
 *
 * Depends only on three. The kit owns 13 cities + 8 armies + 15 people as
 * small pools of quads:
 *
 *   - every symbol is a canvas-painted texture on a shared plane, so its
 *     apparent size is authored in *screen pixels* (ART_DIRECTION §3.4);
 *   - each quad is y-billboarded only (it feels planted, not camera-facing),
 *     and its vertical axis is stretched by 1/cos(pitch) so the pitched
 *     camera sees the authored pixel height exactly;
 *   - world scale is recomputed per frame from camera depth, fov and the
 *     canvas' CSS height, which is the manual equivalent of turning size
 *     attenuation off.
 *
 * The symbols are ink/leaf laid *on* the painting, so their materials are
 * toneMapped=false: the tokens stay the tokens instead of being dimmed by
 * the scene's ACES pass. There is no lighting on a 9px map symbol.
 *
 * Height: pass options.sampleHeight(x,z) — e.g. terrain.sampleHeight(x,z) *
 * stage.getExaggeration() — and the kit re-samples it every frame so the
 * marker stays glued to the surface while the camera / exaggeration moves.
 * Without it every marker sits at y=0.
 */

import * as THREE from 'three';

const TAU = Math.PI * 2;

/* Act-1 geographic frame (must stay identical to src/data/geo.js). */
const GEO = { lon0: 118.6, lon1: 128.4, lat0: 39.2, lat1: 44.4 };
const TW = 104;
const TD = 74;

/* Screen-pixel authoring table. One unit of geometry == one CSS pixel. */
const PX = {
  capital: 9,
  city: 7,
  cityDot: 3,
  person: 7,
  poleW: 4,
  poleH: 20,
  flagW: 12,
  flagH: 8,
  shadowW: 14,
  shadowH: 5,
  lift: 1.5,          // px between symbol base and sampled ground
  shadowLift: 0.35,   // px between contact shadow and ground
  personOpacity: 0.3,
  hoverOpacity: 1,
};

/* Wind is a composition decision: still at 全景/远景, alive from 中景 on. */
const WIND_BY_SHOT = [0, 0.35, 0.7, 1, 1];

/*
 * P1 composition calibration. Symbol size bias is per shot, but constant
 * inside a shot; banners have their own pole-length curve (ART brief).
 */
const SIZE_BIAS = [1.25, 1.15, 1.0, 1.0, 1.0];
const POLE_PX = [12, 15, 18, 22, 24];

/*
 * P0 "grow" system. At 中景 and wider only the symbol exists; the 3D city
 * takes over on approach to 近景 (80%) and is complete at 特写 (100%).
 * Crossfades are a fixed 400ms ease. Army figures start at 近景, people
 * silhouettes at 特写.
 */
const GROW_BY_SHOT = [0, 0, 0, 0, 0];        // 3D city — off by default
const FIGURES_BY_SHOT = [0, 0, 0, 0, 0];     // 3D spears — off by default
const SILHOUETTE_BY_SHOT = [0, 0, 0, 0, 0];  // 3D person silhouettes — off
/* The replacement is a 2D 舆图 glyph; same 400ms hand-off, same anchor. */
const GLYPH_BY_SHOT = [0, 0, 0, 0.82, 1];
const RANKS_BY_SHOT = [0, 0, 0, 1, 1];
const GLYPH_PX = 64;
const GLYPH_CAPITAL_PX = 84;
const TRANSITION_MS = 400;

/* 3D city authoring, local units. Capital is scaled 1.35 in the group;
 * CITY_MODEL_SCALE brings a normal city to ~65px at 特写 / ~40px at 近景. */
const CITY_RADIUS = 0.52;
const CITY_WALL_H = 0.28;
const CITY_WALL_T = 0.045;
const CITY_PLINTH_H = 0.006;
const CITY_MODEL_SCALE = 0.62;
const CITY_HALO_RADIUS = 0.75; // world units — 淡墨地晕, not a shadow

/* 8–12 spears per army, irregular heights ±15%. */
const SPEAR_LAYOUT = [
  [-0.17, 0.08, 1.00], [-0.10, 0.14, 0.88], [-0.02, 0.10, 1.12], [0.07, 0.13, 0.94],
  [0.15, 0.07, 1.05], [-0.13, -0.02, 0.90], [-0.04, -0.08, 1.08], [0.05, -0.03, 0.86],
  [0.12, -0.10, 1.14], [0.00, 0.19, 0.96],
];

/* Fall-back tokens (docs/design/tokens.json, light theme). */
const FALLBACK = {
  silk: '#f3efe6',
  silkDeep: '#eae2cf',
  silkHigh: '#fbf8f1',
  ink: '#2b2417',
  ink2: '#5c5340',
  plain: '#e6d8bd',
  zheshi: '#9a5a2f',
  shiqing: '#2f5f7a',
  gold: '#a5761a',
  goldLight: '#c9962e',
  goldText: '#7a5510',
  vermilion: '#a33327',
  seal: '#b23a2b',
};

/* ------------------------------------------------------------------ */
/* colour input: tokens.json hex strings, palette.js linear Vector3s,  */
/* or THREE.Color. The last two are converted back to the intended     */
/* sRGB token; palette.js values are ACES-precompensated, so the ACES   */
/* forward curve is applied first.                                     */
/* ------------------------------------------------------------------ */

const ACES_IN = [
  [0.59719, 0.35458, 0.04823],
  [0.076, 0.90834, 0.01566],
  [0.0284, 0.13383, 0.83777],
];
const ACES_OUT = [
  [1.60475, -0.53108, -0.07367],
  [-0.10208, 1.10813, -0.00605],
  [-0.00327, -0.07276, 1.07602],
];

function mul3(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

/* Matches palette.js' aces() at exposure 1.0. */
function acesForward(rgb) {
  const k = 1 / 0.6;
  let v = mul3(ACES_IN, [rgb[0] * k, rgb[1] * k, rgb[2] * k]);
  v = v.map((x) => {
    const a = x * (x + 0.0245786) - 0.000090537;
    const b = x * (0.983729 * x + 0.432951) + 0.238081;
    return a / b;
  });
  v = mul3(ACES_OUT, v);
  return v.map((x) => Math.min(1, Math.max(0, x)));
}

function linearToSrgb(x) {
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function channelsToHex(rgb) {
  const n = rgb.map((x) => {
    const v = Math.round(Math.min(1, Math.max(0, x)) * 255);
    return v.toString(16).padStart(2, '0');
  });
  return '#' + n.join('');
}

function toCss(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value.hex === 'string') return value.hex;
  if (value && value.isColor) {
    try {
      return '#' + value.getHexString(THREE.SRGBColorSpace);
    } catch (e) {
      return null;
    }
  }
  if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)) {
    /* palette.js: linear values pre-compensated for ACES -> token linear. */
    return channelsToHex(acesForward([value.x, value.y, value.z]).map(linearToSrgb));
  }
  return null;
}

function at(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (cur == null) return undefined;
    cur = cur[key];
  }
  return cur;
}

function firstCss(candidates) {
  for (const c of candidates) {
    const css = toCss(c);
    if (css) return css;
  }
  return null;
}

const COLOR_PATHS = {
  silk: [
    ['colors', 'light', 'support', 'silk', 'hex'],
    ['colors', 'light', 'support', 'silk'],
    ['colors', 'light', 'silk'],
  ],
  silkDeep: [
    ['colors', 'light', 'support', 'silkDeep', 'hex'],
    ['colors', 'light', 'support', 'silkDeep'],
    ['colors', 'light', 'silkDeep'],
  ],
  silkHigh: [
    ['colors', 'light', 'support', 'silkHigh', 'hex'],
    ['colors', 'light', 'support', 'silkHigh'],
    ['colors', 'light', 'silkHigh'],
  ],
  ink: [
    ['colors', 'light', 'support', 'ink', 'hex'],
    ['colors', 'light', 'support', 'ink'],
    ['colors', 'light', 'ink'],
  ],
  ink2: [
    ['colors', 'light', 'support', 'ink2', 'hex'],
    ['colors', 'light', 'support', 'ink2'],
    ['colors', 'light', 'ink2'],
  ],
  plain: [
    ['colors', 'light', 'terrain', 'bands', 1, 'hex'],
    ['colors', 'light', 'plain'],
    ['plain'],
  ],
  zheshi: [
    ['colors', 'light', 'pigment', 'zheshi', 'hex'],
    ['colors', 'light', 'pigment', 'zheshi'],
    ['colors', 'light', 'zheshi'],
  ],
  shiqing: [
    ['colors', 'light', 'pigment', 'shiqing', 'hex'],
    ['colors', 'light', 'pigment', 'shiqing'],
    ['colors', 'light', 'shiqing'],
  ],
  gold: [
    ['colors', 'light', 'pigment', 'gold', 'hex'],
    ['colors', 'light', 'pigment', 'gold'],
    ['colors', 'light', 'gold'],
  ],
  goldLight: [
    ['colors', 'light', 'pigment', 'goldLight', 'hex'],
    ['colors', 'light', 'pigment', 'goldLight'],
    ['colors', 'light', 'goldLight'],
    ['colors', 'light', 'semantic', 'army', 'jin'],
  ],
  goldText: [
    ['colors', 'light', 'pigment', 'goldText', 'hex'],
    ['colors', 'light', 'pigment', 'goldText'],
    ['colors', 'light', 'goldText'],
  ],
  vermilion: [
    ['colors', 'light', 'pigment', 'vermilion', 'hex'],
    ['colors', 'light', 'pigment', 'vermilion'],
    ['colors', 'light', 'vermilion'],
    ['colors', 'light', 'semantic', 'army', 'ming'],
  ],
  seal: [
    ['colors', 'light', 'pigment', 'seal', 'hex'],
    ['colors', 'light', 'pigment', 'seal'],
    ['colors', 'light', 'seal'],
  ],
};

function resolveColors(tokens) {
  const T = tokens || {};
  const out = {};
  for (const [key, paths] of Object.entries(COLOR_PATHS)) {
    const candidates = paths.map((p) => at(T, p));
    candidates.push(T[key]);
    out[key] = firstCss(candidates) || FALLBACK[key];
  }
  return out;
}

function hexToRgb(hex) {
  let h = String(hex).trim();
  if (h[0] === '#') h = h.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [43, 36, 23];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* Token-to-token mix used for the miniature city's restrained palette. */
function mixHex(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return channelsToHex([
    (A[0] + (B[0] - A[0]) * t) / 255,
    (A[1] + (B[1] - A[1]) * t) / 255,
    (A[2] + (B[2] - A[2]) * t) / 255,
  ]);
}

/* Deterministic grain / wind phases so repeated loads look identical. */
function hashString(s) {
  let h = 2166136261;
  const str = String(s);
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function grain(ctx, x, y, w, h, color, count, alpha, seed) {
  const rand = rng(seed);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.beginPath();
    ctx.arc(x + rand() * w, y + rand() * h, 0.06 + rand() * 0.13, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* canvas symbol painting                                              */
/* ------------------------------------------------------------------ */

function drawCapital(ctx, C) {
  const s = PX.capital;
  ctx.fillStyle = C.gold;
  ctx.beginPath();
  ctx.moveTo(0.14, 0.2);
  ctx.lineTo(s - 0.12, 0.1);
  ctx.lineTo(s - 0.08, s - 0.16);
  ctx.lineTo(0.1, s - 0.08);
  ctx.closePath();
  ctx.fill();

  /* gold-leaf lit / shaded edges: depth without an outline */
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = C.goldLight;
  ctx.fillRect(0.3, 0.28, s - 0.6, 0.85);
  ctx.fillRect(0.3, 0.28, 0.85, s - 0.6);
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = C.goldText;
  ctx.fillRect(0.3, s - 1.15, s - 0.6, 0.8);
  ctx.fillRect(s - 1.15, 0.3, 0.8, s - 1.15);
  ctx.restore();

  grain(ctx, 0.4, 0.4, s - 0.8, s - 0.8, C.ink, 24, 0.055, 0x9a1c);

  /* vermilion inner dot (朱砂内点) */
  ctx.fillStyle = C.seal;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 1.5, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = C.silkHigh;
  ctx.beginPath();
  ctx.arc(s / 2 - 0.25, s / 2 - 0.28, 0.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawCity(ctx, C) {
  const s = PX.city; // 7
  const c = s / 2;

  /* 7px / 1px gold ring */
  ctx.save();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.97;
  ctx.beginPath();
  ctx.arc(c, c, 2.9, 0, TAU);
  ctx.stroke();

  /* a sliver of leaf light on the lit arc */
  ctx.strokeStyle = C.goldLight;
  ctx.lineWidth = 0.5;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.arc(c, c, 2.86, Math.PI * 1.02, Math.PI * 1.72);
  ctx.stroke();
  ctx.restore();

  /* 3px vermilion dot */
  ctx.fillStyle = C.vermilion;
  ctx.beginPath();
  ctx.arc(c, c, 1.5, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = C.silkHigh;
  ctx.beginPath();
  ctx.arc(c - 0.24, c - 0.26, 0.46, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawPerson(ctx, C) {
  const s = PX.person; // 7
  const c = s / 2;

  /* 1px silk ring */
  ctx.strokeStyle = C.silk;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(c, c, 3.0, 0, TAU);
  ctx.stroke();

  /* 5px ink dot, wet edge a hair darker */
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(c, c, 2.45, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.arc(c, c, 2.25, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawPole(ctx, C) {
  /* 4 x 20 plane; ink spans y 1..19 (18px), origin side at the bottom. */
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.moveTo(1.4, 19.2);
  ctx.lineTo(2.55, 19.2);
  ctx.lineTo(2.2, 1.25);
  ctx.lineTo(1.85, 1.25);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = C.silkHigh;
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  ctx.moveTo(1.66, 18.4);
  ctx.lineTo(1.98, 2.1);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(2.02, 1.05, 0.62, 0, TAU);
  ctx.fill();
}

function drawFlag(ctx, C, side) {
  const jin = side === 'jin';
  const cloth = jin ? C.goldLight : C.vermilion;

  /* square corners + painted swallow-tail notch on the trailing edge */
  ctx.beginPath();
  ctx.moveTo(0.15, 0.2);
  ctx.lineTo(11.85, 0.2);
  ctx.lineTo(11.85, 3.1);
  ctx.lineTo(9.9, 4.0);
  ctx.lineTo(11.85, 4.9);
  ctx.lineTo(11.85, 7.8);
  ctx.lineTo(0.15, 7.8);
  ctx.closePath();

  ctx.fillStyle = cloth;
  ctx.fill();

  /* cloth fold: ink wash on the far third */
  ctx.save();
  ctx.clip();
  const fold = ctx.createLinearGradient(7.2, 0, 12, 0);
  fold.addColorStop(0, rgba(C.ink, 0));
  fold.addColorStop(1, rgba(C.ink, 0.14));
  ctx.fillStyle = fold;
  ctx.fillRect(7.2, 0, 4.8, 8);
  ctx.restore();

  if (jin) {
    ctx.save();
    ctx.strokeStyle = C.goldText;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.save();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 0.5;
    ctx.globalAlpha = 0.32;
    ctx.stroke();
    ctx.restore();
  }

  /* top edge catches the light */
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.strokeStyle = C.silkHigh;
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(0.7, 0.5);
  ctx.lineTo(11.2, 0.5);
  ctx.stroke();
  ctx.restore();

  /* heraldic attachment to the pole */
  ctx.save();
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = C.ink;
  ctx.fillRect(0.15, 0.2, 0.55, 7.6);
  ctx.restore();

  grain(ctx, 0.6, 0.6, 10.8, 6.8, C.ink, 12, 0.04, jin ? 0x33aa : 0x77cc);
}

function drawShadow(ctx, C) {
  /* 14 x 5 ink density mask; the material carries the 20% opacity. */
  ctx.save();
  ctx.translate(7, 2.5);
  ctx.scale(1, 0.357);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 7);
  g.addColorStop(0, rgba(C.ink, 0.98));
  g.addColorStop(0.62, rgba(C.ink, 0.56));
  g.addColorStop(0.86, rgba(C.ink, 0.14));
  g.addColorStop(1, rgba(C.ink, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/* 7 x 9 支线人物剪影: 3px head + 5px body, no face, no details. */
function drawSilhouette(ctx, C) {
  ctx.fillStyle = C.ink;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(3.5, 1.9, 1.5, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2.35, 8.55);
  ctx.quadraticCurveTo(2.1, 5.2, 2.55, 3.75);
  ctx.quadraticCurveTo(3.5, 3.35, 4.45, 3.75);
  ctx.quadraticCurveTo(4.9, 5.2, 4.65, 8.55);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = C.silkHigh;
  ctx.beginPath();
  ctx.arc(3.15, 1.6, 0.38, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/* 2 x 6 spear shaft, painted white so the ink material tints it. */
function drawSpear(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.9;
  ctx.fillRect(0.62, 0.45, 0.72, 5.2);
  ctx.globalAlpha = 1;
}

/* 2 x 2 spear tip, painted white so instanceColor can carry the side. */
function drawTip(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(1, 0.1);
  ctx.lineTo(1.95, 1.9);
  ctx.lineTo(0.05, 1.9);
  ctx.closePath();
  ctx.fill();
}

/*
 * Hand-drawn 舆图 city glyph. Deliberately a line drawing, not a model:
 * wobbly wall, gate gap + two gate-tower strokes, 2–3 roof ridges, a very
 * light ochre wash inside the wall. Capital adds an outer dashed 郭 and one
 * gold centre dot. No fills other than the wash, no blue, no shadow.
 */
function drawGlyph(ctx, C, size, variant, capital) {
  const rand = rng(0x7000 + variant * 131 + (capital ? 7 : 0));
  const ink = C.ink;
  const cx = size * 0.5;
  const cy = size * (capital ? 0.55 : 0.54);
  const R = size * (capital ? 0.38 : 0.46);
  const gateHalf = 0.14;
  /* 9–10 uneven sides, strong low-frequency bulges — never a round ring */
  const N = 9 + (variant % 2);
  const start = Math.PI / 2 + gateHalf;
  const end = Math.PI * 2.5 - gateHalf;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let a = start + (end - start) * t;
    if (i > 0 && i < N) a += (rand() - 0.5) * 0.13;
    const wob =
      1 +
      Math.sin(a * 2 + variant * 1.3) * 0.075 +
      Math.sin(a * 3.7 + 0.9) * 0.04 +
      (rand() - 0.5) * 0.05;
    const rr = R * wob;
    pts.push([
      cx + Math.cos(a) * rr,
      cy + Math.sin(a) * rr * (0.9 + variant * 0.018),
    ]);
  }

  /* interior: a barely-there ochre seep, never a fill block */
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  const wash = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R * 1.05);
  wash.addColorStop(0, rgba(C.zheshi, 0.12));
  wash.addColorStop(0.62, rgba(C.zheshi, 0.065));
  wash.addColorStop(1, rgba(C.zheshi, 0.01));
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, size, size);
  const bx = cx + (rand() - 0.5) * R * 1.2;
  const by = cy + (rand() - 0.5) * R;
  const blot = ctx.createRadialGradient(bx, by, 0, bx, by, R * 0.7);
  blot.addColorStop(0, rgba(C.zheshi, 0.05));
  blot.addColorStop(1, rgba(C.zheshi, 0));
  ctx.fillStyle = blot;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  /* wall: open path (gate gap at the south), two slightly offset passes */
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = size * 0.024;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = size * 0.015;
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const o = i % 2 ? 0.5 : -0.4;
    i ? ctx.lineTo(x + o, y - o) : ctx.moveTo(x + o, y - o);
  });
  ctx.stroke();
  ctx.restore();

  /* gate posts + two-stroke gate tower */
  const g0 = pts[0];
  const g1 = pts[pts.length - 1];
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = size * 0.021;
  ctx.globalAlpha = 0.78;
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g0[0], g0[1] + size * 0.032);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(g1[0], g1[1]);
  ctx.lineTo(g1[0], g1[1] + size * 0.032);
  ctx.stroke();
  const gy = cy + R * 0.86;
  const gw = size * 0.075;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = size * 0.021;
  ctx.beginPath();
  ctx.moveTo(cx - gw, gy - size * 0.028);
  ctx.lineTo(cx, gy - size * 0.066);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, gy - size * 0.066);
  ctx.lineTo(cx + gw, gy - size * 0.028);
  ctx.stroke();
  ctx.restore();

  /* scattered roof ridges: exactly 2–3 single ink strokes, asymmetric so
   * they never resolve into a pair of eyes */
  const layouts = [
    [[-0.34, -0.08, -0.38, 0.38], [0.22, 0.30, 0.52, 0.32], [0.12, -0.42, 0.08, 0.27]],
    [[-0.28, 0.30, 0.44, 0.36], [0.30, -0.14, -0.55, 0.38], [-0.13, -0.40, 0.05, 0.3]],
    [[0.28, 0.26, -0.28, 0.37], [-0.32, -0.24, 0.34, 0.34], [0.05, -0.44, -0.12, 0.28]],
  ];
  const roofLayout = layouts[(variant + (capital ? 1 : 0)) % layouts.length];
  /* always three scattered ridges — two would resolve as eyes */
  const roofs = 3;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  for (let k = 0; k < roofs; k++) {
    const [ox, oy, ang, lf] = roofLayout[k];
    const rx = cx + ox * R;
    const ry = cy + oy * R;
    const len = lf * R;
    const ex = Math.cos(ang) * len / 2;
    const ey = Math.sin(ang) * len / 2;
    ctx.globalAlpha = 0.66;
    ctx.lineWidth = size * 0.015;
    ctx.beginPath();
    ctx.moveTo(rx - ex, ry - ey);
    ctx.lineTo(rx + ex, ry + ey);
    ctx.stroke();
  }
  ctx.restore();

  if (capital) {
    /* outer 郭, dashed; one gold centre point */
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = size * 0.012;
    const RR = R * 1.26;
    ctx.setLineDash([size * 0.05, size * 0.04]);
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const rr = RR * (1 + Math.sin(a * 5 + 0.7) * 0.025);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.032, 0, TAU);
    ctx.fill();
  }
}

/* 30 x 4 列阵短线: 7 short ink ticks, not soldiers. */
function drawRanks(ctx, C) {
  ctx.fillStyle = C.ink;
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < 7; i++) {
    ctx.fillRect(0.9 + i * 4.2, 1.1, 2.7, 1.8);
  }
  ctx.globalAlpha = 1;
}

/* 32 x 32 淡墨地晕: an irregular, feathered ink bleed under a city. */
function drawHalo(ctx) {
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15.5);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.46, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.74, 'rgba(255,255,255,0.36)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(16, 16, 15.5, 0, TAU);
  ctx.fill();

  /* a few offset lobes keep it a bleed, not a spotlight */
  const blobs = [
    [10.5, 12.5, 5.5, 0.20], [21.0, 14.0, 4.8, 0.16], [15.0, 22.0, 4.0, 0.14],
    [8.0, 19.0, 5.2, 0.12], [24.0, 20.0, 4.2, 0.1], [22.5, 8.0, 4.6, 0.09],
  ];
  for (const [bx, by, br, alpha] of blobs) {
    const b = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    b.addColorStop(0, `rgba(255,255,255,${alpha})`);
    b.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.fill();
  }

  /* torn, feathered fringe — ink creeping along the silk, not a shadow */
  const rand = rng(0x51a1);
  for (let i = 0; i < 9; i++) {
    const a = rand() * TAU;
    const rr = 9 + rand() * 5.5;
    const bx = 16 + Math.cos(a) * rr;
    const by = 16 + Math.sin(a) * rr;
    const br = 0.9 + rand() * 1.8;
    const alpha = 0.08 + rand() * 0.11;
    const b = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    b.addColorStop(0, `rgba(255,255,255,${alpha})`);
    b.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.fill();
  }

  /* tear bites out of the fringe: ink soaked into silk is never a clean ellipse */
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const er = rng(0x9e2);
  for (let i = 0; i < 9; i++) {
    const a = er() * TAU;
    const rr = 10.5 + er() * 4.2;
    const bx = 16 + Math.cos(a) * rr;
    const by = 16 + Math.sin(a) * rr;
    const br = 1.1 + er() * 2.3;
    const bite = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    bite.addColorStop(0, 'rgba(0,0,0,0.55)');
    bite.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bite;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* miniature city — merged painted faces + 1px ink edges               */
/* ------------------------------------------------------------------ */

function buildCityGeometry(C, capital, seed) {
  const facePositions = [];
  const faceColors = [];
  const linePositions = [];
  const matrix = new THREE.Matrix4();
  const identity = new THREE.Matrix4();
  const vec = new THREE.Vector3();
  const colorCache = new Map();
  const rand = rng((seed * 9973) >>> 0);

  /*
   * Restrained 绢本 palette, mixed only from tokens:
   *   墙 = 米黄 e6d8bd + 赭石 9a5a2f (≈#cbac8b), 墙顶再压一档
   *   屋面 = 石青 2f5f7a 冲淡到 ≈45% 明度 (≈#5d7d8b), 屋脊 huaqing 29425c
   */
  const wallHex = mixHex(C.plain, C.zheshi, 0.35);
  const wallTopHex = mixHex(wallHex, C.ink, 0.26);
  const padHex = mixHex(wallHex, C.plain, 0.25);
  const roofHex = mixHex(C.shiqing, C.plain, 0.22);
  const roofShadeHex = mixHex(roofHex, C.ink, 0.24);
  const ridgeHex = C.huaqing;
  const plasterHex = mixHex(C.plain, wallHex, 0.4);
  const doorHex = C.ink2;
  const ink = C.ink;

  function colorOf(hex) {
    if (!colorCache.has(hex)) {
      const c = new THREE.Color(hex);
      colorCache.set(hex, [c.r, c.g, c.b]);
    }
    return colorCache.get(hex);
  }

  /* pigment granulation: ±4.5% per vertex, no lighting, no texture fetch */
  function grainAt(x, y, z) {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 0.001) * 43758.5453;
    return 0.955 + (n - Math.floor(n)) * 0.09;
  }

  function place(x, y, z, ry = 0) {
    matrix.makeRotationY(ry);
    matrix.setPosition(x, y, z);
    return matrix;
  }

  function pushTri(a, b, c, at, hex) {
    const col = colorOf(hex);
    for (const p of [a, b, c]) {
      vec.set(p[0], p[1], p[2]).applyMatrix4(at);
      facePositions.push(vec.x, vec.y, vec.z);
      const g = grainAt(vec.x, vec.y, vec.z);
      /* faint vertical ink wash: lower pigment sits heavier */
      const w = 0.93 + 0.07 * Math.min(1, Math.max(0, (vec.y - CITY_PLINTH_H) / 0.5));
      faceColors.push(col[0] * g * w, col[1] * g * w, col[2] * g * w);
    }
  }

  function quad(a, b, c, d, at, hex) {
    pushTri(a, b, c, at, hex);
    pushTri(a, c, d, at, hex);
  }

  function addFaces(geo, at, hex) {
    const color = colorOf(hex);
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(at);
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      facePositions.push(p[i], p[i + 1], p[i + 2]);
      const n = grainAt(p[i], p[i + 1], p[i + 2]);
      const w = 0.93 + 0.07 * Math.min(1, Math.max(0, (p[i + 1] - CITY_PLINTH_H) / 0.5));
      faceColors.push(color[0] * n * w, color[1] * n * w, color[2] * n * w);
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }

  function box(w, h, d, x, y, z, ry, hex) {
    addFaces(new THREE.BoxGeometry(w, h, d), place(x, y, z, ry), hex);
  }

  function boxAt(w, h, d, lx, ly, lz, at, hex) {
    const m = new THREE.Matrix4().copy(at).multiply(new THREE.Matrix4().makeTranslation(lx, ly, lz));
    addFaces(new THREE.BoxGeometry(w, h, d), m, hex);
  }

  function pushLine(a, b) {
    linePositions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }

  function line(a, b, at) {
    const p = [0, 0];
    for (let i = 0; i < 2; i++) {
      vec.set((i ? b : a)[0], (i ? b : a)[1], (i ? b : a)[2]).applyMatrix4(at);
      p[i] = [vec.x, vec.y, vec.z];
    }
    pushLine(p[0], p[1]);
  }

  /* two-slope gable: both planes read, eave + gable + ridge outlined once */
  function gable(w, d, h, x, yBase, z, ry) {
    const at = place(x, yBase, z, ry);
    const hw = w / 2;
    const hd = d / 2;
    const A = [-hw, 0, -hd];
    const B = [hw, 0, -hd];
    const Cc = [hw, 0, hd];
    const D = [-hw, 0, hd];
    const E = [-hw, h, 0];
    const F = [hw, h, 0];
    quad(A, B, F, E, at, roofHex);
    quad(D, Cc, F, E, at, roofShadeHex);
    pushTri(A, D, E, at, plasterHex);
    pushTri(B, Cc, F, at, plasterHex);
    boxAt(w, 0.03, 0.03, 0, h, 0, at, ridgeHex);
    boxAt(w, 0.012, 0.014, 0, 0, -hd, at, ridgeHex);
    boxAt(w, 0.012, 0.014, 0, 0, hd, at, ridgeHex);
    line(A, B, at);
    line(B, Cc, at);
    line(Cc, D, at);
    line(D, A, at);
    line(A, E, at);
    line(D, E, at);
    line(B, F, at);
    line(Cc, F, at);
    line(E, F, at);
  }

  const R = CITY_RADIUS;
  const base = CITY_PLINTH_H;
  const wallTopY = base + CITY_WALL_H;

  /* slightly irregular 8-gon: radius ±3.5%, angle ±1.6° */
  const verts = [];
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8 + (rand() - 0.5) * 0.08;
    const r = R * (1 + (rand() - 0.5) * 0.085);
    verts.push([Math.sin(a) * r, Math.cos(a) * r]);
  }

  /* low earth pad — no hard plinth; the halo does the grounding */
  for (let i = 0; i < 8; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 8];
    pushTri([0, base, 0], [a[0] * 1.04, base, a[1] * 1.04], [b[0] * 1.04, base, b[1] * 1.04], identity, padHex);
  }

  const outer = [];
  for (const [x, z] of verts) {
    const l = Math.hypot(x, z) || 1;
    const nx = x / l;
    const nz = z / l;
    outer.push([x + nx * (CITY_WALL_T / 2 + 0.008), z + nz * (CITY_WALL_T / 2 + 0.008)]);
  }

  /* rammed-earth wall + darker capping course, no per-face outlines */
  const gates = [];
  for (let i = 0; i < 8; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 8];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) + 0.03;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    const yaw = Math.atan2(-dz, dx);
    box(len, CITY_WALL_H, CITY_WALL_T, mx, base + CITY_WALL_H / 2, mz, yaw, wallHex);
    box(len, 0.04, CITY_WALL_T + 0.024, mx, base + CITY_WALL_H - 0.02, mz, yaw, wallTopHex);
    /* darker footing course — the wall sits in the ground, not on it */
    box(len, 0.032, CITY_WALL_T + 0.016, mx, base + 0.016, mz, yaw, wallTopHex);
    gates.push({ mx, mz, yaw });

    const o = outer[i];
    const o2 = outer[(i + 1) % 8];
    pushLine([o[0], wallTopY, o[1]], [o2[0], wallTopY, o2[1]]);
    pushLine([o[0], base, o[1]], [o[0], wallTopY, o[1]]);
  }

  function gateAt(seg, studs) {
    const nl = Math.hypot(seg.mx, seg.mz) || 1;
    const nx = seg.mx / nl;
    const nz = seg.mz / nl;
    const gx = seg.mx + nx * (CITY_WALL_T / 2 + 0.016);
    const gz = seg.mz + nz * (CITY_WALL_T / 2 + 0.016);
    const gateW = 0.16;
    const gateH = 0.18;
    box(gateW, gateH, 0.03, gx, base + gateH / 2, gz, seg.yaw, doorHex);

    const tx = Math.cos(seg.yaw);
    const tz = -Math.sin(seg.yaw);
    if (studs) {
      for (const u of [-0.045, 0, 0.045]) {
        for (const y of [0.1, 0.145]) {
          box(
            0.014, 0.014, 0.008,
            gx + tx * u + nx * 0.018,
            base + y,
            gz + tz * u + nz * 0.018,
            seg.yaw,
            C.gold
          );
        }
      }
    }

    const gm = new THREE.Matrix4().makeRotationY(seg.yaw).setPosition(gx, base, gz);
    line([-gateW / 2, 0.01, 0.016], [-gateW / 2, gateH, 0.016], gm);
    line([gateW / 2, 0.01, 0.016], [gateW / 2, gateH, 0.016], gm);
    line([-gateW / 2, gateH, 0.016], [gateW / 2, gateH, 0.016], gm);

    const towerY = wallTopY;
    box(0.20, 0.10, 0.13, gx - nx * 0.012, towerY + 0.05, gz - nz * 0.012, seg.yaw, plasterHex);
    gable(0.25, 0.16, 0.11, gx - nx * 0.012, towerY + 0.10, gz - nz * 0.012, seg.yaw);
  }

  /* south gate, plus a second one for a capital */
  let south = gates[0];
  let north = gates[0];
  for (const g of gates) {
    if (g.mz > south.mz) south = g;
    if (g.mz < north.mz) north = g;
  }
  gateAt(south, true);
  if (capital) gateAt(north, false);

  /* 4 or 6 irregular, overlapping pitched-roof houses */
  const spots = capital
    ? [[-0.20, 0.12], [0.16, 0.16], [-0.09, -0.20], [0.21, -0.07], [-0.25, -0.04], [0.02, -0.27]]
    : [[-0.20, 0.11], [0.17, 0.15], [-0.09, -0.19], [0.20, -0.09]];
  spots.forEach(([sx, sz], k) => {
    const hx = sx + (rand() - 0.5) * 0.045;
    const hz = sz + (rand() - 0.5) * 0.045;
    const w = 0.10 + rand() * 0.028;
    const d = 0.082 + rand() * 0.022;
    const h = 0.055 + rand() * 0.022;
    const ry = (rand() - 0.5) * 1.1;
    box(w, h, d, hx, base + h / 2, hz, ry, k % 2 ? plasterHex : wallHex);
    gable(w + 0.038, d + 0.034, 0.098 + rand() * 0.032, hx, base + h, hz, ry);
  });

  /* one gold flag inside, on a 1px ink line (no pole geometry) */
  const poleH = capital ? 0.3 : 0.25;
  const flagW = capital ? 0.15 : 0.125;
  const flagH = capital ? 0.085 : 0.07;
  pushLine([0.008, base, 0], [0.008, base + poleH, 0], ink);
  box(flagW, flagH, 0.006, 0.008 + flagW / 2, base + poleH - flagH / 2, 0, 0, C.goldLight);

  const faces = new THREE.BufferGeometry();
  faces.setAttribute('position', new THREE.Float32BufferAttribute(facePositions, 3));
  faces.setAttribute('color', new THREE.Float32BufferAttribute(faceColors, 3));
  faces.computeBoundingSphere();

  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  lines.computeBoundingSphere();

  return {
    faces,
    lines,
    triangles: facePositions.length / 9,
    edges: linePositions.length / 6,
  };
}

/* ------------------------------------------------------------------ */
/* public kit                                                          */
/* ------------------------------------------------------------------ */

export function createMarkerKit({
  scene,
  camera,
  renderer,
  tokens = null,
  sampleHeight = null,
  onPersonHover = null,
  onPersonSelect = null,
  reducedMotion = null,
  hoverRadius = 22,
  mobileHoverRadius = 30,
} = {}) {
  if (!scene || !camera || !renderer) {
    throw new Error('createMarkerKit: scene, camera and renderer are required');
  }
  if (typeof document === 'undefined') {
    throw new Error('createMarkerKit: browser canvas is required');
  }

  const C = resolveColors(tokens);
  const canvas = renderer.domElement;
  const maxAniso = Math.min(4, renderer.capabilities?.getMaxAnisotropy?.() || 1);

  const root = new THREE.Group();
  root.name = 'marker-kit';
  scene.add(root);

  /* ---------------- textures ---------------- */
  const SS = 8; // canvas supersampling: 8 texels per authored pixel

  function tex(logicalW, logicalH, draw) {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(logicalW * SS));
    cv.height = Math.max(1, Math.ceil(logicalH * SS));
    const ctx = cv.getContext('2d');
    ctx.setTransform(SS, 0, 0, SS, 0, 0);
    draw(ctx);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = maxAniso;
    t.needsUpdate = true;
    return t;
  }

  const textures = {
    capital: tex(PX.capital, PX.capital, (ctx) => drawCapital(ctx, C)),
    city: tex(PX.city, PX.city, (ctx) => drawCity(ctx, C)),
    person: tex(PX.person, PX.person, (ctx) => drawPerson(ctx, C)),
    pole: tex(PX.poleW, PX.poleH, (ctx) => drawPole(ctx, C)),
    flagJin: tex(PX.flagW, PX.flagH, (ctx) => drawFlag(ctx, C, 'jin')),
    flagMing: tex(PX.flagW, PX.flagH, (ctx) => drawFlag(ctx, C, 'ming')),
    shadow: tex(PX.shadowW, PX.shadowH, (ctx) => drawShadow(ctx, C)),
    silhouette: tex(7, 9, (ctx) => drawSilhouette(ctx, C)),
    spear: tex(2, 6, (ctx) => drawSpear(ctx)),
    tip: tex(2, 2, (ctx) => drawTip(ctx)),
    halo: tex(32, 32, (ctx) => drawHalo(ctx)),
    glyph0: tex(GLYPH_PX, GLYPH_PX, (ctx) => drawGlyph(ctx, C, GLYPH_PX, 0, false)),
    glyph1: tex(GLYPH_PX, GLYPH_PX, (ctx) => drawGlyph(ctx, C, GLYPH_PX, 1, false)),
    glyph2: tex(GLYPH_PX, GLYPH_PX, (ctx) => drawGlyph(ctx, C, GLYPH_PX, 2, false)),
    glyphCapital: tex(GLYPH_CAPITAL_PX, GLYPH_CAPITAL_PX, (ctx) => drawGlyph(ctx, C, GLYPH_CAPITAL_PX, 3, true)),
    ranks: tex(30, 4, (ctx) => drawRanks(ctx, C)),
  };

  /* ---------------- shared geometry ---------------- */
  function symbolGeo(w, h) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2, 0); // origin at the planted base
    return g;
  }

  const geometries = {
    capital: symbolGeo(PX.capital, PX.capital),
    city: symbolGeo(PX.city, PX.city),
    person: symbolGeo(PX.person, PX.person),
    pole: (() => {
      const g = new THREE.PlaneGeometry(PX.poleW, PX.poleH);
      g.translate(0, PX.poleH / 2, 0);
      return g;
    })(),
    flag: (() => {
      const g = new THREE.PlaneGeometry(PX.flagW, PX.flagH);
      g.translate(PX.flagW / 2, 0, 0); // pivot on the pole edge
      return g;
    })(),
    shadow: (() => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.rotateX(-Math.PI / 2);
      return g;
    })(),
    silhouette: (() => {
      const g = new THREE.PlaneGeometry(7, 9);
      g.translate(0, 4.5, 0);
      return g;
    })(),
    spear: (() => {
      const g = new THREE.PlaneGeometry(2, 6);
      g.translate(0, 3, 0);
      return g;
    })(),
    tip: (() => {
      const g = new THREE.PlaneGeometry(2, 2);
      g.translate(0, 6.1, 0);
      return g;
    })(),
    halo: (() => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.rotateX(-Math.PI / 2);
      return g;
    })(),
    glyph: (() => {
      /* one unit plane, origin at the planted base; instances scale to 64/84px */
      const g = new THREE.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
      return g;
    })(),
    ranks: (() => {
      const g = new THREE.PlaneGeometry(30, 4);
      g.translate(0, 2, 0);
      return g;
    })(),
  };

  /* ---------------- materials ---------------- */
  const base = {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    fog: false,
    alphaTest: 0.012,
  };

  const materials = {
    capital: new THREE.MeshBasicMaterial({ ...base, map: textures.capital }),
    city: new THREE.MeshBasicMaterial({ ...base, map: textures.city }),
    pole: new THREE.MeshBasicMaterial({ ...base, map: textures.pole }),
    flagJin: new THREE.MeshBasicMaterial({ ...base, map: textures.flagJin }),
    flagMing: new THREE.MeshBasicMaterial({ ...base, map: textures.flagMing }),
    personBase: new THREE.MeshBasicMaterial({ ...base, map: textures.person, opacity: 1 }),
    /* tiny grounding smudge only: 6×3px, 10% ink (people 4%) */
    shadow: new THREE.MeshBasicMaterial({
      ...base,
      map: textures.shadow,
      opacity: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
    shadowPerson: new THREE.MeshBasicMaterial({
      ...base,
      map: textures.shadow,
      opacity: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
    silhouetteBase: new THREE.MeshBasicMaterial({ ...base, map: textures.silhouette, opacity: 0 }),
    spear: new THREE.MeshBasicMaterial({ ...base, map: textures.spear, color: new THREE.Color(C.ink) }),
    figureTip: new THREE.MeshBasicMaterial({ ...base, map: textures.tip }),
    /* 淡墨地晕: one instanced bleed plane for all cities */
    halo: new THREE.MeshBasicMaterial({
      ...base,
      map: textures.halo,
      color: new THREE.Color(C.ink),
      opacity: 0,
      alphaTest: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    glyph0: new THREE.MeshBasicMaterial({ ...base, map: textures.glyph0, opacity: 0, side: THREE.DoubleSide }),
    glyph1: new THREE.MeshBasicMaterial({ ...base, map: textures.glyph1, opacity: 0, side: THREE.DoubleSide }),
    glyph2: new THREE.MeshBasicMaterial({ ...base, map: textures.glyph2, opacity: 0, side: THREE.DoubleSide }),
    glyphCapital: new THREE.MeshBasicMaterial({ ...base, map: textures.glyphCapital, opacity: 0, side: THREE.DoubleSide }),
    ranks: new THREE.MeshBasicMaterial({ ...base, map: textures.ranks, opacity: 0 }),
    /* world-scale miniature city: vertex-coloured faces + light ink segments */
    cityFace: new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
      fog: false,
      alphaTest: 0.01,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
    cityLine: new THREE.LineBasicMaterial({
      color: new THREE.Color(C.ink),
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  };

  materials.capital.renderOrder = 12;
  materials.city.renderOrder = 12;
  materials.pole.renderOrder = 12;
  materials.flagJin.renderOrder = 12;
  materials.flagMing.renderOrder = 12;
  materials.personBase.renderOrder = 13;
  materials.silhouetteBase.renderOrder = 13;
  materials.spear.renderOrder = 12;
  materials.figureTip.renderOrder = 12;
  materials.shadow.renderOrder = 11;
  materials.shadowPerson.renderOrder = 11;
  materials.halo.renderOrder = 6;
  materials.cityFace.renderOrder = 7;
  materials.cityLine.renderOrder = 8;
  materials.glyph0.renderOrder = 13;
  materials.glyph1.renderOrder = 13;
  materials.glyph2.renderOrder = 13;
  materials.glyphCapital.renderOrder = 13;
  materials.ranks.renderOrder = 12;
  /* city shadows fade with the symbol; tiny and light */
  materials.cityShadow = materials.shadow.clone();
  materials.cityShadow.opacity = 0.1;
  materials.cityShadow.renderOrder = 11;

  /* ---------------- state ---------------- */
  const lists = { city: [], army: [], person: [] };
  const markers = [];
  const byKey = new Map();
  const city3d = [];

  let shot = 0;
  let elapsed = 0;
  let wind = 0;
  let hovered = null;
  let press = null;
  let running = true;

  /*
   * Two 400ms tweens: sizes follow the shot immediately (P1), detail
   * (city / figures / silhouettes) waits until the camera is actually close
   * so a 全景 -> 特写 flight does not dissolve the symbol while the city is
   * still a two-pixel speck.
   */
  const sizes = {
    bias: SIZE_BIAS[0],
    pole: POLE_PX[0],
    fromBias: SIZE_BIAS[0],
    fromPole: POLE_PX[0],
    toBias: SIZE_BIAS[0],
    toPole: POLE_PX[0],
    start: 0,
    active: false,
  };
  const detail = {
    grow: GROW_BY_SHOT[0],
    glyph: GLYPH_BY_SHOT[0],
    ranks: RANKS_BY_SHOT[0],
    figures: FIGURES_BY_SHOT[0],
    silhouette: SILHOUETTE_BY_SHOT[0],
    from: null,
    to: null,
    start: 0,
    active: false,
    pending: false,
  };
  const detailTargets = GROW_BY_SHOT.map((g, i) => ({
    grow: g,
    glyph: GLYPH_BY_SHOT[i],
    ranks: RANKS_BY_SHOT[i],
    figures: FIGURES_BY_SHOT[i],
    silhouette: SILHOUETTE_BY_SHOT[i],
  }));

  let figureMesh = null;
  let tipMesh = null;
  let figureCount = 0;
  let haloMesh = null;
  const glyphMeshes = [];
  let ranksMesh = null;

  const mq = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reduced = reducedMotion == null ? !!mq?.matches : !!reducedMotion;
  const onMqChange = (e) => {
    reduced = !!e.matches;
  };
  if (reducedMotion == null && mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMqChange);
    else if (mq.addListener) mq.addListener(onMqChange);
  }

  const prevCursor = canvas.style.cursor;

  /* scratch objects — no per-frame allocation */
  const _inv = new THREE.Matrix4();
  const _camSpace = new THREE.Vector3();
  const _proj = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _size = new THREE.Vector2();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _mat = new THREE.Matrix4();
  const _up = new THREE.Vector3(0, 1, 0);

  function projectLonLat(lon, lat) {
    return {
      x: ((lon - GEO.lon0) / (GEO.lon1 - GEO.lon0)) * TW - TW / 2,
      z: ((GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0)) * TD - TD / 2,
    };
  }

  function keyOf(type, id) {
    return `${type}:${id}`;
  }

  /* ---------------- builders ---------------- */
  function addShadow(material) {
    const mesh = new THREE.Mesh(geometries.shadow, material);
    root.add(mesh);
    return mesh;
  }

  function addCity(city) {
    const isCapital = city.kind === 'capital';
    const geo = isCapital ? geometries.capital : geometries.city;
    const mat = isCapital ? materials.capital : materials.city;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, mat));
    root.add(group);

    const shadow = addShadow(materials.cityShadow);
    const p = projectLonLat(city.lon, city.lat);
    const id = city.id ?? `city-${lists.city.length}`;
    const m = {
      type: 'city',
      id,
      data: city,
      group,
      shadow,
      x: p.x,
      z: p.z,
      sizePx: isCapital ? PX.capital : PX.city,
      centerPx: (isCapital ? PX.capital : PX.city) / 2,
      sx: 0,
      sy: 0,
      depth: 0,
      active: true,
    };

    /* world-scale miniature city */
    const seed = hashString(id);
    const cityGeo = buildCityGeometry(C, isCapital, Math.floor(seed * 16777216));
    const cg = new THREE.Group();
    cg.add(new THREE.Mesh(cityGeo.faces, materials.cityFace));
    cg.add(new THREE.LineSegments(cityGeo.lines, materials.cityLine));
    cg.scale.setScalar((isCapital ? 1.35 : 1) * CITY_MODEL_SCALE);
    cg.rotation.y = (hashString(`${id}-yaw`) - 0.5) * 0.5;
    cg.visible = false;
    root.add(cg);
    const entry = {
      marker: m,
      group: cg,
      geo: cityGeo,
      triangles: cityGeo.triangles,
      edges: cityGeo.edges,
      capital: isCapital,
    };
    city3d.push(entry);
    m.city3d = entry;

    lists.city.push(m);
    markers.push(m);
    byKey.set(keyOf('city', id), m);
  }

  function addArmy(army) {
    const side = army.side === 'jin' ? 'jin' : 'ming';
    const group = new THREE.Group();
    const body = new THREE.Group();

    const pole = new THREE.Mesh(geometries.pole, materials.pole);
    const pivot = new THREE.Group();
    pivot.position.set(0.45, 14, 0);
    const flag = new THREE.Mesh(
      geometries.flag,
      side === 'jin' ? materials.flagJin : materials.flagMing
    );
    pivot.add(flag);
    body.add(pole, pivot);
    body.rotation.z = 0.045 * Math.sin(Number(army.heading) || 0);
    group.add(body);
    root.add(group);

    const shadow = addShadow(materials.shadow);
    const p = projectLonLat(army.lon, army.lat);
    const id = army.id ?? `army-${lists.army.length}`;
    const seed = hashString(id);
    const m = {
      type: 'army',
      id,
      data: army,
      group,
      body,
      pivot,
      pole,
      shadow,
      x: p.x,
      z: p.z,
      sizePx: PX.poleH,
      centerPx: PX.poleH / 2,
      sx: 0,
      sy: 0,
      depth: 0,
      active: true,
      period: 1.6 + 1.4 * seed,   // 1.6–3.0s
      phase: seed * TAU,
    };
    lists.army.push(m);
    markers.push(m);
    byKey.set(keyOf('army', id), m);
  }

  function addPerson(person) {
    const material = materials.personBase.clone();
    material.opacity = 0;
    const silhouetteMat = materials.silhouetteBase.clone();
    silhouetteMat.opacity = 0;

    const group = new THREE.Group();
    const dot = new THREE.Mesh(geometries.person, material);
    const silhouette = new THREE.Mesh(geometries.silhouette, silhouetteMat);
    silhouette.visible = false;
    group.add(dot, silhouette);
    group.visible = false;
    root.add(group);

    const shadow = addShadow(materials.shadowPerson);
    shadow.visible = false;
    const p = projectLonLat(person.lon, person.lat);
    const id = person.id ?? `person-${lists.person.length}`;
    const m = {
      type: 'person',
      id,
      data: person,
      group,
      dot,
      silhouette,
      shadow,
      material,
      silhouetteMat,
      x: p.x,
      z: p.z,
      sizePx: PX.person,
      centerPx: PX.person / 2,
      sx: 0,
      sy: 0,
      depth: 0,
      active: true,
      opacity: 0,
      target: person.visible === false ? 0 : PX.personOpacity,
    };
    lists.person.push(m);
    markers.push(m);
    byKey.set(keyOf('person', id), m);
  }

  function clearFigures() {
    if (figureMesh) {
      root.remove(figureMesh);
      figureMesh.dispose?.();
      figureMesh = null;
    }
    if (tipMesh) {
      root.remove(tipMesh);
      tipMesh.dispose?.();
      tipMesh = null;
    }
    figureCount = 0;
  }

  function clearHalos() {
    if (haloMesh) {
      root.remove(haloMesh);
      haloMesh.dispose?.();
      haloMesh = null;
    }
  }

  function rebuildHalos() {
    clearHalos();
    if (!city3d.length) return;
    const mesh = new THREE.InstancedMesh(geometries.halo, materials.halo, city3d.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 6;
    root.add(mesh);
    haloMesh = mesh;
  }

  function rebuildFigures() {
    clearFigures();
    if (!lists.army.length) return;
    const count = lists.army.length * SPEAR_LAYOUT.length;
    const body = new THREE.InstancedMesh(geometries.spear, materials.spear, count);
    const tips = new THREE.InstancedMesh(geometries.tip, materials.figureTip, count);
    body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    tips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    body.frustumCulled = false;
    tips.frustumCulled = false;
    body.visible = false;
    tips.visible = false;
    let i = 0;
    const gold = new THREE.Color(C.goldLight);
    const red = new THREE.Color(C.vermilion);
    for (const m of lists.army) {
      const tint = m.data.side === 'jin' ? gold : red;
      for (let k = 0; k < SPEAR_LAYOUT.length; k++) {
        tips.setColorAt(i, tint);
        i++;
      }
    }
    if (tips.instanceColor) tips.instanceColor.needsUpdate = true;
    root.add(body, tips);
    figureMesh = body;
    tipMesh = tips;
    figureCount = count;
  }

  function clearGlyphs() {
    for (const g of glyphMeshes) {
      root.remove(g.mesh);
      g.mesh.dispose?.();
    }
    glyphMeshes.length = 0;
  }

  function rebuildGlyphs() {
    clearGlyphs();
    if (!lists.city.length) return;
    const groups = new Map();
    for (const m of lists.city) {
      const key = m.data.kind === 'capital' ? 'capital' : Math.floor(hashString(m.id) * 3);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    const mats = {
      0: materials.glyph0,
      1: materials.glyph1,
      2: materials.glyph2,
      capital: materials.glyphCapital,
    };
    for (const [key, items] of groups) {
      const mesh = new THREE.InstancedMesh(geometries.glyph, mats[key], items.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 13;
      root.add(mesh);
      glyphMeshes.push({
        mesh,
        items,
        size: key === 'capital' ? GLYPH_CAPITAL_PX : GLYPH_PX,
      });
    }
  }

  function clearRanks() {
    if (ranksMesh) {
      root.remove(ranksMesh);
      ranksMesh.dispose?.();
      ranksMesh = null;
    }
  }

  function rebuildRanks() {
    clearRanks();
    if (!lists.army.length) return;
    const mesh = new THREE.InstancedMesh(geometries.ranks, materials.ranks, lists.army.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 12;
    root.add(mesh);
    ranksMesh = mesh;
  }

  function clearList(type) {
    for (const m of lists[type]) {
      root.remove(m.group);
      if (m.shadow) root.remove(m.shadow);
      if (m.type === 'person') {
        m.material?.dispose();
        m.silhouetteMat?.dispose();
      }
      byKey.delete(keyOf(m.type, m.id));
    }
    lists[type].length = 0;
    for (let i = markers.length - 1; i >= 0; i--) {
      if (markers[i].type === type) markers.splice(i, 1);
    }
    if (type === 'city') {
      for (const c of city3d) {
        root.remove(c.group);
        c.geo.faces.dispose();
        c.geo.lines.dispose();
      }
      city3d.length = 0;
      clearHalos();
      clearGlyphs();
    }
    if (type === 'army') {
      clearFigures();
      clearRanks();
    }
    if (hovered && hovered.type === type) setHovered(null);
  }

  function setCities(cities) {
    clearList('city');
    if (Array.isArray(cities)) {
      for (const c of cities) {
        if (c && Number.isFinite(c.lon) && Number.isFinite(c.lat)) addCity(c);
      }
    }
    rebuildHalos();
    rebuildGlyphs();
  }

  function setArmies(armies) {
    clearList('army');
    if (Array.isArray(armies)) {
      for (const a of armies) {
        if (a && Number.isFinite(a.lon) && Number.isFinite(a.lat)) addArmy(a);
      }
    }
    rebuildFigures();
    rebuildRanks();
  }

  function setPeople(people) {
    clearList('person');
    if (Array.isArray(people)) {
      for (const p of people) {
        if (p && Number.isFinite(p.lon) && Number.isFinite(p.lat)) addPerson(p);
      }
    }
  }

  function easeSmooth(t) {
    return t * t * (3 - 2 * t);
  }

  function transitionSeconds() {
    return reduced ? 0.12 : TRANSITION_MS / 1000;
  }

  function startDetailTween() {
    detail.from = {
      grow: detail.grow,
      glyph: detail.glyph,
      ranks: detail.ranks,
      figures: detail.figures,
      silhouette: detail.silhouette,
    };
    detail.to = { ...detailTargets[shot] };
    detail.start = elapsed;
    detail.active = true;
    detail.pending = false;
  }

  function setShot(level) {
    const next = Math.max(0, Math.min(4, Math.round(Number(level) || 0)));
    if (next === shot) return;
    shot = next;

    sizes.fromBias = sizes.bias;
    sizes.fromPole = sizes.pole;
    sizes.toBias = SIZE_BIAS[shot];
    sizes.toPole = POLE_PX[shot];
    sizes.start = elapsed;
    sizes.active = true;

    const target = detailTargets[shot];
    const rising =
      target.grow > detail.grow + 1e-4 ||
      target.glyph > detail.glyph + 1e-4 ||
      target.ranks > detail.ranks + 1e-4 ||
      target.figures > detail.figures + 1e-4 ||
      target.silhouette > detail.silhouette + 1e-4;
    if (rising) {
      /* wait until the camera is genuinely near; see detailIsClose() */
      detail.pending = true;
      detail.active = false;
      detail.to = { ...target };
    } else {
      startDetailTween();
    }
  }

  /* ---------------- hover ---------------- */
  function setHovered(m) {
    if (hovered === m) return;
    hovered = m;
    canvas.style.cursor = m ? 'pointer' : prevCursor;
    if (typeof onPersonHover === 'function') {
      onPersonHover(m ? m.data : null, m || null);
    }
  }

  function hitTest(x, y) {
    const w = canvas.clientWidth || renderer.getSize(_size).x || 1;
    const radius = w < 600 ? mobileHoverRadius : hoverRadius;
    let best = null;
    let bestDist = radius * radius;
    for (const m of lists.person) {
      if (!m.group.visible || m.opacity <= 0.02) continue;
      const dx = m.sx - x;
      const dy = m.sy - y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDist) {
        bestDist = d2;
        best = m;
      }
    }
    return best;
  }

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? canvas.clientWidth / rect.width : 1;
    const sy = rect.height > 0 ? canvas.clientHeight / rect.height : 1;
    return {
      x: (event.clientX - rect.left) * sx,
      y: (event.clientY - rect.top) * sy,
    };
  }

  function onPointerMove(event) {
    const p = localPoint(event);
    setHovered(hitTest(p.x, p.y));
  }

  function onPointerLeave() {
    setHovered(null);
  }

  function onPointerDown(event) {
    press = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event) {
    if (!press) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    press = null;
    if (dx * dx + dy * dy > 36) return; // it was a drag, not a tap
    /* Touch taps do not necessarily emit pointermove first, so resolve the
     * hit at the release point as well as from hover (mouse / pen). */
    const p = localPoint(event);
    const target = hovered || hitTest(p.x, p.y);
    if (target && typeof onPersonSelect === 'function') {
      onPersonSelect(target.data, target);
    }
  }

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);

  /* ---------------- per-frame ---------------- */

  function updatePerson(m, dt) {
    const visible = m.data.visible !== false;
    const target = !visible ? 0 : hovered === m ? PX.hoverOpacity : PX.personOpacity;
    const k = 1 - Math.exp(-dt / 0.12); // ~180ms ease (ART §6.4 fast)
    m.opacity += (target - m.opacity) * k;
    if (Math.abs(target - m.opacity) < 0.004) m.opacity = target;
    const dot = m.opacity * (1 - detail.silhouette);
    const sil = m.opacity * detail.silhouette;
    m.material.opacity = dot;
    m.silhouetteMat.opacity = sil;
    m.dot.visible = dot > 0.01;
    m.silhouette.visible = sil > 0.01;
    m.active = m.opacity > 0.015;
  }

  function detailIsClose(tanHalf, cssH) {
    if (shot < 3) return false;
    let nearest = Infinity;
    for (const m of markers) {
      _camSpace.set(m.x, 0, m.z).applyMatrix4(_inv);
      const depth = -_camSpace.z;
      if (depth > camera.near && depth < nearest) nearest = depth;
    }
    if (!Number.isFinite(nearest)) return false;
    return (CITY_WALL_H * CITY_MODEL_SCALE * cssH) / (2 * nearest * tanHalf) >= 7.0;
  }

  function updateCity3D() {
    const show = detail.grow > 0.005;
    if (haloMesh) {
      haloMesh.visible = show;
      materials.halo.opacity = 0.2 * detail.grow;
    }
    let i = 0;
    for (const c of city3d) {
      if (!show) {
        c.group.visible = false;
        i++;
        continue;
      }
      const m = c.marker;
      let h = 0;
      if (typeof sampleHeight === 'function') {
        const v = sampleHeight(m.x, m.z);
        if (Number.isFinite(v)) h = v;
      }
      /* sunk a hair into the terrain; the ink halo does the grounding */
      c.group.position.set(m.x, h - 0.004, m.z);
      c.group.visible = true;

      if (haloMesh) {
        const d = CITY_HALO_RADIUS * 2;
        _pos.set(m.x, h + 0.006, m.z);
        _quat.identity();
        _scale.set(d, 1, d);
        _mat.compose(_pos, _quat, _scale);
        haloMesh.setMatrixAt(i, _mat);
      }
      i++;
    }
    if (haloMesh) haloMesh.instanceMatrix.needsUpdate = true;
  }

  function updateFigures(tanHalf, cssH, cosPitch) {
    if (!figureMesh || !tipMesh || figureCount === 0) return;
    const show = detail.figures > 0.01;
    figureMesh.visible = show;
    tipMesh.visible = show;
    if (!show) return;
    materials.spear.opacity = detail.figures;
    materials.figureTip.opacity = detail.figures;

    let i = 0;
    for (const m of lists.army) {
      let h = 0;
      if (typeof sampleHeight === 'function') {
        const v = sampleHeight(m.x, m.z);
        if (Number.isFinite(v)) h = v;
      }
      const hd = Number(m.data.heading) || 0;
      const cos = Math.cos(hd);
      const sin = Math.sin(hd);
      for (const [ox, oz, hf] of SPEAR_LAYOUT) {
        const wx = m.x + ox * cos + oz * sin;
        const wz = m.z - ox * sin + oz * cos;
        _camSpace.set(wx, h, wz).applyMatrix4(_inv);
        const depth = -_camSpace.z;
        if (depth > camera.near && depth < camera.far) {
          const s = (2 * depth * tanHalf) / cssH;
          _pos.set(wx, h + 0.5 * s, wz);
          _quat.setFromAxisAngle(_up, Math.atan2(camera.position.x - wx, camera.position.z - wz));
          /* ±15% height keeps the spear line irregular */
          _scale.set(s, (s / cosPitch) * hf, s);
          _mat.compose(_pos, _quat, _scale);
        } else {
          _mat.makeScale(0, 0, 0);
        }
        figureMesh.setMatrixAt(i, _mat);
        tipMesh.setMatrixAt(i, _mat);
        i++;
      }
    }
    figureMesh.instanceMatrix.needsUpdate = true;
    tipMesh.instanceMatrix.needsUpdate = true;
  }

  function updateArmyWind(m) {
    if (!m.pivot) return;
    const w = wind;
    const t = elapsed * (TAU / m.period) + m.phase;
    /* free-edge throw stays ≤ 2px (12px cloth × ~0.1 rad ≈ 1.2px) */
    m.pivot.rotation.y = w * (0.10 * Math.sin(t) + 0.03 * Math.sin(t * 2.7 + 1.1));
    m.pivot.rotation.x = w * 0.035 * Math.sin(t * 1.3 + 0.6);
  }

  /* 2D 舆图 city glyphs: 64/84px screen-constant, one instanced mesh per variant */
  function updateGlyphs(cosPitch) {
    const show = detail.glyph > 0.005;
    materials.glyph0.opacity = detail.glyph;
    materials.glyph1.opacity = detail.glyph;
    materials.glyph2.opacity = detail.glyph;
    materials.glyphCapital.opacity = detail.glyph;
    for (const g of glyphMeshes) {
      g.mesh.visible = show;
      if (!show) continue;
      let i = 0;
      for (const m of g.items) {
        if (m.glyphOk && Number.isFinite(m.glyphBaseY)) {
          _pos.set(m.x, m.glyphBaseY, m.z);
          _quat.setFromAxisAngle(_up, m.glyphYaw);
          _scale.set(g.size * m.glyphScale, g.size * (m.glyphScale / cosPitch), 1);
          _mat.compose(_pos, _quat, _scale);
        } else {
          _mat.makeScale(0, 0, 0);
        }
        g.mesh.setMatrixAt(i++, _mat);
      }
      g.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /* 2D 列阵短线 under every banner, one instanced mesh for all armies */
  function updateRanks(cosPitch) {
    if (!ranksMesh) return;
    const show = detail.ranks > 0.01;
    ranksMesh.visible = show;
    materials.ranks.opacity = detail.ranks;
    if (!show) return;
    let i = 0;
    for (const m of lists.army) {
      if (m.rankOk && Number.isFinite(m.rankY)) {
        _pos.set(m.x, m.rankY, m.z);
        _quat.setFromAxisAngle(_up, m.rankYaw);
        _scale.set(m.rankScale, m.rankScale / cosPitch, m.rankScale);
        _mat.compose(_pos, _quat, _scale);
      } else {
        _mat.makeScale(0, 0, 0);
      }
      ranksMesh.setMatrixAt(i++, _mat);
    }
    ranksMesh.instanceMatrix.needsUpdate = true;
  }

  function hide(m) {
    m.group.visible = false;
    if (m.shadow) m.shadow.visible = false;
    if (m.type === 'city') m.glyphOk = false;
    if (m.type === 'army') m.rankOk = false;
    m.sx = NaN;
    m.sy = NaN;
  }

  function update(dt) {
    if (!running) return;
    const d = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
    elapsed += d;

    camera.updateMatrixWorld();
    _inv.copy(camera.matrixWorld).invert();
    camera.getWorldDirection(_fwd);

    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    const cssW = canvas.clientWidth || renderer.getSize(_size).x || 1;
    const cssH = canvas.clientHeight || renderer.getSize(_size).y || 1;
    /* view direction is not unit-length in XY once pitched: this is the
     * foreshortening factor we have to undo on the billboard's local Y. */
    const cosPitch = Math.max(0.32, Math.hypot(_fwd.x, _fwd.z));

    /* P1 size/banner tweens begin with the shot change (400ms). */
    const dur = transitionSeconds();
    if (sizes.active) {
      const t = Math.min(1, (elapsed - sizes.start) / dur);
      const e = easeSmooth(t);
      sizes.bias = sizes.fromBias + (sizes.toBias - sizes.fromBias) * e;
      sizes.pole = sizes.fromPole + (sizes.toPole - sizes.fromPole) * e;
      if (t >= 1) sizes.active = false;
    }

    /* P0 detail waits until the nearest city is genuinely large on screen. */
    if (detail.pending && detailIsClose(tanHalf, cssH)) startDetailTween();
    if (detail.active) {
      const t = Math.min(1, (elapsed - detail.start) / dur);
      const e = easeSmooth(t);
      detail.grow = detail.from.grow + (detail.to.grow - detail.from.grow) * e;
      detail.glyph = detail.from.glyph + (detail.to.glyph - detail.from.glyph) * e;
      detail.ranks = detail.from.ranks + (detail.to.ranks - detail.from.ranks) * e;
      detail.figures = detail.from.figures + (detail.to.figures - detail.from.figures) * e;
      detail.silhouette =
        detail.from.silhouette + (detail.to.silhouette - detail.from.silhouette) * e;
      if (t >= 1) detail.active = false;
    }

    const windTarget = reduced ? 0 : WIND_BY_SHOT[shot] ?? 1;
    wind += (windTarget - wind) * (1 - Math.exp(-d / 0.22));

    /* dot <-> 舆图 glyph crossfade: opacities always sum to 1 */
    const symOpacity = Math.max(0, 1 - detail.glyph);
    materials.capital.opacity = symOpacity;
    materials.city.opacity = symOpacity;
    materials.cityShadow.opacity = 0.1 * symOpacity;
    /* 3D city materials stay at zero (GROW_BY_SHOT is all zero by default) */
    materials.cityFace.opacity = detail.grow;
    materials.cityLine.opacity = detail.grow * 0.38;
    materials.halo.opacity = detail.grow * 0.2;

    for (const m of markers) {
      if (m.type === 'person') {
        updatePerson(m, d);
      } else if (m.type === 'army') {
        updateArmyWind(m);
      }

      if (!m.active) {
        hide(m);
        continue;
      }

      let h = 0;
      if (typeof sampleHeight === 'function') {
        const v = sampleHeight(m.x, m.z);
        if (Number.isFinite(v)) h = v;
      }

      /* camera-space depth at the planted base */
      _camSpace.set(m.x, h, m.z).applyMatrix4(_inv);
      const depth = -_camSpace.z;
      if (!(depth > camera.near) || depth > camera.far) {
        hide(m);
        continue;
      }

      const s = (2 * depth * tanHalf) / cssH; // world units per CSS pixel
      /* P1: cities/people carry the per-shot size bias; banners use their
       * own pole curve and keep the flag cloth fixed. */
      const scale = m.type === 'army' ? s : s * sizes.bias;
      const y = h + PX.lift * s;

      m.group.position.set(m.x, y, m.z);
      m.group.rotation.set(
        0,
        Math.atan2(camera.position.x - m.x, camera.position.z - m.z),
        0
      );
      m.group.scale.set(scale, scale / cosPitch, scale);
      m.group.visible = true;

      if (m.type === 'army') {
        m.pole.scale.y = sizes.pole / PX.poleH;
        m.pivot.position.y = sizes.pole * 0.95 - PX.flagH / 2;
        m.rankOk = true;
        m.rankY = y;
        m.rankScale = s;
        m.rankYaw = m.group.rotation.y;
      } else if (m.type === 'city') {
        m.group.visible = symOpacity > 0.01;
        m.glyphOk = true;
        m.glyphBaseY = y;
        m.glyphScale = s;
        m.glyphYaw = m.group.rotation.y;
      }

      if (m.shadow) {
        m.shadow.position.set(m.x, h + PX.shadowLift * s, m.z);
        m.shadow.rotation.set(0, m.group.rotation.y, 0);
        /* ≤3px tall, never the old 14×5 patch */
        m.shadow.scale.set(scale * 6, 1, scale * 3);
        m.shadow.visible = m.group.visible;
      }

      /* screen position of the symbol's visual centre (hover + debug) */
      _proj.set(m.x, y + m.centerPx * (scale / cosPitch), m.z).project(camera);
      m.sx = (_proj.x * 0.5 + 0.5) * cssW;
      m.sy = (-_proj.y * 0.5 + 0.5) * cssH;
      m.depth = depth;
    }

    updateCity3D();
    updateFigures(tanHalf, cssH, cosPitch);
    updateGlyphs(cosPitch);
    updateRanks(cosPitch);

    if (hovered && (!hovered.group.visible || hovered.opacity <= 0.02)) {
      setHovered(null);
    }
  }

  /* ---------------- public handle ---------------- */
  function getMarker(type, id) {
    const m = byKey.get(keyOf(type, id));
    if (!m) return null;
    return {
      id: m.id,
      type: m.type,
      x: m.x,
      z: m.z,
      screenX: m.sx,
      screenY: m.sy,
      depth: m.depth,
      sizePx: m.sizePx,
      visible: m.group.visible,
      opacity: m.type === 'person' ? m.opacity : 1,
    };
  }

  function dispose() {
    running = false;
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.style.cursor = prevCursor;
    if (reducedMotion == null && mq) {
      if (mq.removeEventListener) mq.removeEventListener('change', onMqChange);
      else if (mq.removeListener) mq.removeListener(onMqChange);
    }
    clearList('city');
    clearList('army');
    clearList('person');
    scene.remove(root);
    for (const g of Object.values(geometries)) g.dispose();
    for (const t of Object.values(textures)) t.dispose();
    for (const mat of Object.values(materials)) mat.dispose();
  }

  function getCity3D(id) {
    const m = byKey.get(keyOf('city', id));
    if (!m || !m.city3d) return null;
    const c = m.city3d;
    return {
      id,
      worldX: m.x,
      worldZ: m.z,
      screenX: m.sx,
      screenY: m.sy,
      visible: c.group.visible,
      enabled: GROW_BY_SHOT.some((v) => v > 0),
      capital: c.capital,
      triangles: c.triangles,
      edges: c.edges,
      drawCalls: 2,
    };
  }

  function getGlyphRect(id) {
    const m = byKey.get(keyOf('city', id));
    if (!m || detail.glyph < 0.01 || !m.glyphOk || !Number.isFinite(m.sx)) return null;
    const size = m.data.kind === 'capital' ? GLYPH_CAPITAL_PX : GLYPH_PX;
    const baseY = m.sy + m.centerPx * sizes.bias;
    return {
      x: m.sx - size / 2,
      y: baseY - size,
      width: size,
      height: size,
      baseX: m.sx,
      baseY,
      labelX: m.sx + size / 2 + 8,
      labelY: baseY - 10,
      opacity: detail.glyph,
    };
  }

  return {
    setCities,
    setArmies,
    setPeople,
    setShot,
    update,
    dispose,
    getMarker,
    getCity3D,
    getGlyphRect,
    getDetailState: () => ({
      grow: detail.grow,
      glyph: detail.glyph,
      ranks: detail.ranks,
      figures: detail.figures,
      silhouette: detail.silhouette,
      pending: detail.pending,
      active: detail.active,
      symbolOpacity: Math.max(0, 1 - detail.glyph),
      glyphOpacity: detail.glyph,
      ranksOpacity: detail.ranks,
      cityOpacity: detail.grow,
      bias: sizes.bias,
      polePx: sizes.pole,
      sizeActive: sizes.active,
    }),
    getStats: () => {
      let triangles = 0;
      let edges = 0;
      for (const c of city3d) {
        triangles += c.triangles;
        edges += c.edges;
      }
      const cityEnabled = GROW_BY_SHOT.some((v) => v > 0);
      const figuresEnabled = FIGURES_BY_SHOT.some((v) => v > 0);
      const cityCalls = city3d.length * 2 + (haloMesh ? 1 : 0);
      return {
        markers: markers.length,
        city3d: city3d.length,
        cityTriangles: triangles,
        cityTrianglesPerCity: city3d.length ? triangles / city3d.length : 0,
        cityEdges: edges,
        city3dEnabled: cityEnabled,
        cityDrawCalls: cityEnabled ? cityCalls : 0,
        city3dPotentialDrawCalls: cityCalls,
        haloDrawCalls: cityEnabled && haloMesh ? 1 : 0,
        figureInstances: figureCount,
        figuresEnabled,
        figureDrawCalls: figuresEnabled && figureMesh ? 2 : 0,
        figurePotentialDrawCalls: figureMesh ? 2 : 0,
        silhouettesEnabled: SILHOUETTE_BY_SHOT.some((v) => v > 0),
        glyphDrawCalls: glyphMeshes.length,
        glyphVariants: glyphMeshes.length,
        ranksDrawCalls: ranksMesh ? 1 : 0,
        symbolDrawCalls:
          lists.city.length * 2 +
          lists.army.length * 3 +
          lists.person.length * 3,
      };
    },
    getHoveredPerson: () => (hovered ? hovered.data : null),
    getCounts: () => ({
      cities: lists.city.length,
      armies: lists.army.length,
      people: lists.person.length,
    }),
    getShot: () => shot,
    isReducedMotion: () => reduced,
  };
}

