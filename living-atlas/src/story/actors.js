/*
 * Story actor layer — armies as moving columns, cities as state machines.
 *
 * Public contract (docs/STORY_MOTION.md):
 *   createStoryLayer({ scene, camera, renderer, sampleHeight, tokens })
 *     .setChapter(index)
 *     .setBeat(visualBeat)       // deterministic seek
 *     .evaluate(visualBeat)      // PURE: no scene access, no wall clock
 *     .update(dt, visualBeat)    // applies evaluated state to the scene
 *     .getActors() / .getCities()
 *     .dispose()
 *
 * Determinism is structural: every position, trail sample, dust puff, city
 * smoke column and banner state is derived from (chapter, beat, static data).
 * `update` never integrates motion with dt; it only reads `evaluate(beat)`.
 *
 * Visual language: ink silhouettes (#2b2417), gold (#a5761a / #c9962e) and
 * vermilion (#a33327) spear tips and banners, on the silk ground.  No glow,
 * no decorative gradients, no toy-uniform blocks: figures are irregular
 * silhouette marks arranged in 2-3 ranks behind one banner, with a legible
 * world-scaled march-trail ribbon and a small dust tail.
 */

import * as THREE from 'three';
import { CITIES } from '../data/cities.js';
import { GEO, TW, TD } from '../data/geo.js';
import { PATHS, samplePath } from './paths.js';
import { CHOREOGRAPHY, chapterWindow } from './choreography.js';

const TAU = Math.PI * 2;

/* ---------------------------------------------------------------- palette */

const FALLBACK = Object.freeze({
  silk: '#f3efe6',
  silkHigh: '#fbf8f1',
  ink: '#2b2417',
  ink2: '#5c5340',
  plain: '#e6d8bd',
  gold: '#a5761a',
  goldLight: '#c9962e',
  vermilion: '#a33327',
  seal: '#b23a2b',
});

function deepGet(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (cur == null) return undefined;
    cur = cur[key];
  }
  return cur;
}

function resolveColors(tokens) {
  const pick = (paths, fallback) => {
    for (const p of paths) {
      const v = deepGet(tokens, p);
      if (typeof v === 'string' && v.trim()) return v.trim();
      const hex = v && typeof v === 'object' ? v.hex : null;
      if (typeof hex === 'string' && hex.trim()) return hex.trim();
    }
    return fallback;
  };
  return {
    silk: pick([['colors', 'light', 'support', 'silk', 'hex'], ['silk']], FALLBACK.silk),
    silkHigh: pick(
      [['colors', 'light', 'support', 'silkHigh', 'hex'], ['silkHigh']],
      FALLBACK.silkHigh
    ),
    ink: pick([['colors', 'light', 'support', 'ink', 'hex'], ['ink']], FALLBACK.ink),
    ink2: pick([['colors', 'light', 'support', 'ink2', 'hex'], ['ink2']], FALLBACK.ink2),
    plain: pick([['colors', 'light', 'terrain', 'bands', 1, 'hex'], ['plain']], FALLBACK.plain),
    gold: pick([['colors', 'light', 'pigment', 'gold', 'hex'], ['gold']], FALLBACK.gold),
    goldLight: pick(
      [['colors', 'light', 'pigment', 'goldLight', 'hex'], ['goldLight']],
      FALLBACK.goldLight
    ),
    vermilion: pick(
      [['colors', 'light', 'pigment', 'vermilion', 'hex'], ['vermilion']],
      FALLBACK.vermilion
    ),
    seal: pick([['colors', 'light', 'pigment', 'seal', 'hex'], ['seal']], FALLBACK.seal),
  };
}

/* -------------------------------------------------------------- utilities */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

function hash01(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function fract(x) {
  return x - Math.floor(x);
}

function lonLatToWorld(lon, lat) {
  return {
    x: ((lon - GEO.lon0) / (GEO.lon1 - GEO.lon0)) * TW - TW / 2,
    z: ((GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0)) * TD - TD / 2,
  };
}

function worldToLonLat(x, z) {
  return {
    lon: GEO.lon0 + ((x + TW / 2) / TW) * (GEO.lon1 - GEO.lon0),
    lat: GEO.lat1 - ((z + TD / 2) / TD) * (GEO.lat1 - GEO.lat0),
  };
}

function cityById(id) {
  return CITIES.find((c) => c.id === id) || null;
}

function resolveCastPoint(cast) {
  if (cast && typeof cast.from === 'string') {
    const city = cityById(cast.from);
    if (city) return { lon: city.lon, lat: city.lat };
  }
  if (cast && cast.from && Number.isFinite(cast.from.lon) && Number.isFinite(cast.from.lat)) {
    return { lon: cast.from.lon, lat: cast.from.lat };
  }
  const hetuala = cityById('hetuala');
  return { lon: hetuala.lon, lat: hetuala.lat };
}

/* --------------------------------------------------------------- textures */

function canvasTexture(logicalW, logicalH, draw, opts = {}) {
  const ss = opts.ss ?? 4;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(logicalW * ss));
  cv.height = Math.max(1, Math.ceil(logicalH * ss));
  const ctx = cv.getContext('2d');
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  draw(ctx);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* 16 x 64 ink soldier mark: head knob, shoulders, coat tapering into two
 * stride-split legs.  Painted white so instance colour stays ink; the shaft
 * occupies ~67.5% of the texture width and ~93.6% of its height.  At 13–30
 * screen px this reads as a massed rank of infantry, not a loose tick. */
function drawSilhouette(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(8.0, 5.2, 2.5, 2.9, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(5.4, 9.0);
  ctx.quadraticCurveTo(8.0, 7.4, 10.6, 9.0);
  ctx.quadraticCurveTo(12.0, 18.0, 10.6, 29.0);
  ctx.quadraticCurveTo(13.4, 37.0, 13.2, 45.0);
  ctx.lineTo(12.6, 62.2);
  ctx.lineTo(9.2, 62.2);
  ctx.quadraticCurveTo(8.6, 51.0, 8.0, 41.0);
  ctx.quadraticCurveTo(7.4, 51.0, 6.8, 62.2);
  ctx.lineTo(3.4, 62.2);
  ctx.lineTo(2.8, 45.0);
  ctx.quadraticCurveTo(2.6, 37.0, 5.4, 29.0);
  ctx.quadraticCurveTo(4.0, 18.0, 5.4, 9.0);
  ctx.closePath();
  ctx.fill();
}

/* 4 x 6 gold/vermilion tip, painted white so instanceColor tints it. */
function drawTip(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(2, 0.2);
  ctx.quadraticCurveTo(3.15, 2.1, 2.55, 3.4);
  ctx.quadraticCurveTo(1.45, 2.1, 1.45, 0.2);
  ctx.closePath();
  ctx.fill();
}

/* 4 x 64 pole: a 1 screen-px ink line with a small finial. */
function drawPole(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(1.0, 2.2, 2.0, 61.0);
  ctx.beginPath();
  ctx.arc(2.0, 1.9, 1.05, 0, TAU);
  ctx.fill();
}

/* 8 x 8 leading dot, painted white so instanceColor carries the side. */
function drawLead(ctx) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(4, 4, 2.9, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(4, 4, 1.5, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/* 16 x 24 irregular vertical cloth.  The fill is white so instanceColor tints
 * it; the ink border and folds stay dark.  Bottom edge is deliberately uneven
 * and the two trailing corners do not align. */
function drawFlag(ctx) {
  const cloth = () => {
    ctx.beginPath();
    ctx.moveTo(0.7, 0.9);
    ctx.lineTo(14.5, 1.4);
    ctx.lineTo(14.0, 7.8);
    ctx.lineTo(15.3, 10.9);
    ctx.lineTo(13.2, 13.8);
    ctx.lineTo(14.6, 17.2);
    ctx.lineTo(12.4, 22.7);
    ctx.lineTo(9.1, 21.2);
    ctx.lineTo(6.6, 23.0);
    ctx.lineTo(3.1, 20.8);
    ctx.lineTo(0.9, 16.2);
    ctx.closePath();
  };
  cloth();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#2b2417';
  ctx.lineWidth = 0.7;
  ctx.globalAlpha = 0.8;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.save();
  cloth();
  ctx.clip();
  /* ink wash on the trailing third + one soft vertical fold */
  ctx.globalAlpha = 0.36;
  ctx.fillStyle = '#2b2417';
  ctx.fillRect(9.6, 0.9, 5.4, 22.0);
  ctx.globalAlpha = 0.2;
  ctx.fillRect(6.0, 0.9, 1.2, 22.0);
  ctx.restore();
}

/* 32 x 32 舆图 city ring: wobbly wall, south gate gap, gold-less ink mark. */
function drawCityGlyph(ctx) {
  const cx = 16;
  const cy = 16;
  const R = 10.6;
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.9;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI / 2 + 0.22 + (i / 10) * (TAU - 0.44);
    const wob = 1 + Math.sin(a * 3 + 0.7) * 0.07;
    const x = cx + Math.cos(a) * R * wob;
    const y = cy + Math.sin(a) * R * wob * 0.94;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.stroke();

  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx - 3.2, cy + 1.4);
  ctx.lineTo(cx, cy - 3.4);
  ctx.lineTo(cx + 3.2, cy + 1.4);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/* 32 x 32 soft ink dust. */
function drawDust(ctx) {
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(16, 16, 15, 0, TAU);
  ctx.fill();
}

/* 64 x 64 soft, torn smoke puff (no clean circle edge). */
function drawSmoke(ctx) {
  const g = ctx.createRadialGradient(32, 30, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.52)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, TAU);
  ctx.fill();
  /* three offset lobes so it reads as drifting ink, not a spotlight */
  for (const [x, y, r] of [[22, 22, 12], [43, 25, 10], [37, 43, 11]]) {
    const b = ctx.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, 'rgba(255,255,255,0.24)');
    b.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
}

/* ------------------------------------------------------- evaluation helpers */

const SCRIPT_ACTIONS = new Map();

function preparedActions(script) {
  if (!SCRIPT_ACTIONS.has(script)) {
    const start = script.__startBeat;
    const sorted = script.actions
      .map((a) => ({
        ...a,
        absoluteAtBeat: start + a.atBeat,
        duration: Math.max(0.001, a.durBeats || 0.001),
      }))
      .sort((a, b) => a.absoluteAtBeat - b.absoluteAtBeat || a.verb.localeCompare(b.verb));
    SCRIPT_ACTIONS.set(script, sorted);
  }
  return SCRIPT_ACTIONS.get(script);
}

/* Per-actor action slice, cached on the actor for the current script.  An
 * actor must never see another actor's verbs — that fold is the difference
 * between "this column marches" and "everyone copies the last action". */
function actionsForActor(actor, script) {
  if (actor.__script !== script) {
    actor.__script = script;
    actor.__actions = preparedActions(script).filter((a) => a.actor === actor.id);
  }
  return actor.__actions;
}

function actorBase(actor) {
  if (!actor.__base) {
    const p = resolveCastPoint(actor);
    actor.__base = { ...p, ...lonLatToWorld(p.lon, p.lat) };
  }
  return actor.__base;
}

/*
 * Core actor state at a beat.  This is the only motion integrator in the file
 * and it is a pure fold over the authored action list.
 */
function coreActorState(actor, beat, actions) {
  const base = actorBase(actor);
  let lon = base.lon;
  let lat = base.lat;
  let heading = 0;
  let mode = 'idle';
  let lastAction = null;

  for (const a of actions) {
    if (beat < a.absoluteAtBeat) break;
    const t = clamp01((beat - a.absoluteAtBeat) / a.duration);
    const eased = smooth(t);
    const terminal = beat >= a.absoluteAtBeat + a.duration;
    const path = a.path ? PATHS[a.path] : null;

    switch (a.verb) {
      case 'march':
      case 'retreat': {
        if (path) {
          const p = samplePath(path, eased);
          lon = p.lon;
          lat = p.lat;
          heading = p.heading;
        }
        mode = terminal ? 'idle' : a.verb;
        break;
      }
      case 'clash': {
        if (path) {
          const p = samplePath(path, eased);
          lon = p.lon;
          lat = p.lat;
          heading = p.heading;
        }
        mode = terminal ? 'idle' : 'clash';
        break;
      }
      case 'volley':
        mode = terminal ? 'idle' : 'volley';
        break;
      case 'camp':
        mode = 'camp';
        break;
      case 'besiege': {
        const city = a.target ? cityById(a.target) : null;
        if (city) {
          lon = city.lon;
          lat = city.lat;
        }
        mode = 'besiege';
        break;
      }
      case 'fall': {
        /* A fall aimed at a city is a city event; the actor keeps its stance. */
        if (!(a.target && cityById(a.target))) mode = 'fall';
        break;
      }
      case 'raise':
        mode = 'raise';
        break;
      case 'claim':
        mode = 'claim';
        break;
      default:
        break;
    }
    lastAction = a;
    /* Keep scanning: a later action that starts while the previous one is
     * still running (e.g. a volley during the final march) must win.  Sorting
     * by absolute beat means the first future action stops the fold. */
  }

  const world = lonLatToWorld(lon, lat);
  return {
    lon,
    lat,
    x: world.x,
    z: world.z,
    heading,
    mode,
    lastAction,
  };
}

/*
 * City state at a beat.  States are the four names STORY_MOTION.md fixes:
 * 安 (held) → 围 (besieged) → 破 (broken) / 降 (surrendered).
 */
function coreCityState(city, beat, actions) {
  let state = '安';
  let holder = city.id === 'hetuala' ? 'jin' : 'ming';
  let since = null;
  let lower = 0;

  for (const a of actions) {
    if (beat < a.absoluteAtBeat) break;
    const t = clamp01((beat - a.absoluteAtBeat) / 0.9);
    const blend = smooth(t);

    if (a.verb === 'besiege' && a.target === city.id) {
      const targetLower = 0.35;
      lower += (targetLower - lower) * blend;
      state = '围';
      since = a.absoluteAtBeat;
    } else if (a.verb === 'fall' && a.target === city.id) {
      const targetLower = 1;
      lower += (targetLower - lower) * blend;
      state = a.to === '降' ? '降' : '破';
      holder = 'jin';
      since = a.absoluteAtBeat;
    } else if (a.verb === 'raise' && a.target === city.id) {
      lower += (0 - lower) * blend;
      state = '安';
      if (a.side === 'jin' || a.side === 'ming') holder = a.side;
      else holder = 'jin';
      since = a.absoluteAtBeat;
    }
  }

  const smokeTarget = state === '围' ? 0.55 : state === '破' ? 1 : state === '降' ? 0.18 : 0;
  const smokeSince = since == null ? 0 : clamp01((beat - since) / 0.7);
  const smoke = smokeSince > 0 ? smokeTarget * smooth(smokeSince) : 0;

  return {
    state,
    holder,
    bannerLower: lower,
    smoke,
    since,
    smokeTarget,
  };
}

/* ----------------------------------------------------------- layer factory */

export function createStoryLayer({
  scene,
  camera,
  renderer,
  sampleHeight = null,
  tokens = null,
} = {}) {
  if (!scene || !camera) {
    throw new Error('createStoryLayer: scene and camera are required');
  }
  if (typeof document === 'undefined') {
    throw new Error('createStoryLayer: browser canvas is required');
  }

  const C = resolveColors(tokens);
  const inkColor = new THREE.Color(C.ink);
  /* Strict story palette: ink #2b2417 · vermilion #a33327 · gold #a5761a ·
   * silk #f3efe6.  Flag and tip are the only coloured marks. */
  const goldColor = new THREE.Color(C.gold);
  const vermilionColor = new THREE.Color(C.vermilion);
  const gateColors = {
    安: new THREE.Color(C.gold),
    围: new THREE.Color(C.vermilion),
    破: new THREE.Color(C.ink),
    降: new THREE.Color(C.silkHigh),
  };
  const glyphColors = {
    安: new THREE.Color(C.ink),
    围: new THREE.Color(C.vermilion),
    破: new THREE.Color(C.vermilion),
    降: new THREE.Color(C.gold),
  };

  const root = new THREE.Group();
  root.name = 'story-actor-layer';
  scene.add(root);

  const sample = (x, z) => {
    if (typeof sampleHeight !== 'function') return 0;
    const v = sampleHeight(x, z);
    return Number.isFinite(v) ? v : 0;
  };

  /* ---------------- textures & materials ---------------- */

  const textures = {
    silhouette: canvasTexture(16, 64, drawSilhouette, { ss: 6 }),
    tip: canvasTexture(4, 6, drawTip, { ss: 8 }),
    pole: canvasTexture(4, 64, drawPole, { ss: 8 }),
    flag: canvasTexture(16, 24, drawFlag, { ss: 6 }),
    lead: canvasTexture(8, 8, drawLead, { ss: 8 }),
    city: canvasTexture(32, 32, drawCityGlyph, { ss: 4 }),
    dust: canvasTexture(32, 32, drawDust, { ss: 2 }),
    smoke: canvasTexture(64, 64, drawSmoke, { ss: 2 }),
  };

  const basic = {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    side: THREE.DoubleSide,
    /* Flat ink marks: one blended pass is the authored look.  The three.js
     * default would draw every double-sided transparent instance twice. */
    forceSinglePass: true,
  };

  const materials = {
    silhouette: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.silhouette,
      color: inkColor,
      alphaTest: 0.06,
    }),
    tip: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.tip,
      color: 0xffffff,
      opacity: 0.9,
      alphaTest: 0.06,
    }),
    pole: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.pole,
      color: inkColor,
      alphaTest: 0.06,
    }),
    flag: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.flag,
      color: 0xffffff,
      opacity: 0.86,
      alphaTest: 0.06,
    }),
    lead: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.lead,
      color: 0xffffff,
      opacity: 0.95,
      alphaTest: 0.06,
    }),
    city: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.city,
      color: 0xffffff,
      alphaTest: 0.06,
    }),
    gate: new THREE.MeshBasicMaterial({
      ...basic,
      color: 0xffffff,
      opacity: 0.92,
    }),
    dust: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.dust,
      color: inkColor,
      opacity: 0.42,
      toneMapped: false,
    }),
    smoke: new THREE.MeshBasicMaterial({
      ...basic,
      map: textures.smoke,
      color: inkColor,
      opacity: 0.34,
      toneMapped: false,
    }),
    trail: new THREE.ShaderMaterial({
      uniforms: {
        uInk: { value: inkColor.clone() },
        uOpacity: { value: 0.5 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uInk;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.003) discard;
          gl_FragColor = vec4(uInk, vAlpha * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  };

  /* ---------------- pooling ---------------- */

  const maxCast = Math.max(...CHOREOGRAPHY.map((s) => s.cast.length));
  const maxCities = CITIES.length;
  const FIGURES_PER_ACTOR = 48;
  const DUST_PER_ACTOR = 12;
  const PENNANTS_PER_ACTOR = 2;
  const SMOKE_PER_CITY = 6;
  const TRAIL_SEGMENTS = 24;
  const TRAIL_SPAN_BEATS = 4;
  const TRAIL_HALF_PX = 9.0; /* ≈18px wash at the head, fading to a point */

  const maxFigures = maxCast * FIGURES_PER_ACTOR;
  const maxDust = maxCast * DUST_PER_ACTOR;
  const maxSmoke = maxCities * SMOKE_PER_CITY;

  /* Unit geometries with the base planted at y = 0. */
  function plantedPlane(w, h) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2, 0);
    return g;
  }

  const geometries = {
    silhouette: plantedPlane(1, 1),
    tip: plantedPlane(1, 1),
    pole: plantedPlane(1, 1),
    flag: (() => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.translate(0.5, -0.5, 0); /* pivot at the top-left, cloth hangs down */
      return g;
    })(),
    city: plantedPlane(1, 1),
    gate: plantedPlane(1, 1),
    lead: new THREE.PlaneGeometry(1, 1),
    billboard: new THREE.PlaneGeometry(1, 1),
  };

  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  function instanced(geometry, material, count, renderOrder, colored = false) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, zeroMatrix);
    mesh.instanceMatrix.needsUpdate = true;
    if (colored) {
      const white = new THREE.Color(0xffffff);
      for (let i = 0; i < count; i++) mesh.setColorAt(i, white);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    root.add(mesh);
    return mesh;
  }

  const meshes = {
    trail: null,
    dust: instanced(geometries.billboard, materials.dust, maxDust, 4),
    cityGlyph: instanced(geometries.city, materials.city, maxCities, 10, true),
    cityGate: instanced(geometries.gate, materials.gate, maxCities, 10, true),
    cityPole: instanced(geometries.pole, materials.pole, maxCities, 11),
    cityFlag: instanced(geometries.flag, materials.flag, maxCities, 11, true),
    smoke: instanced(geometries.billboard, materials.smoke, maxSmoke, 9),
    armyPole: instanced(geometries.pole, materials.pole, maxCast, 12),
    armyFlag: instanced(geometries.flag, materials.flag, maxCast, 12, true),
    armyPennantPole: instanced(geometries.pole, materials.pole, maxCast * PENNANTS_PER_ACTOR, 12),
    armyPennant: instanced(geometries.flag, materials.flag, maxCast * PENNANTS_PER_ACTOR, 12, true),
    leadDot: instanced(geometries.lead, materials.lead, maxCast, 13, true),
    figureBody: instanced(geometries.silhouette, materials.silhouette, maxFigures, 12),
    figureTip: instanced(geometries.tip, materials.tip, maxFigures, 12, true),
  };

  /* ---------------- march-trail ribbon ---------------- */

  const trailVertexCount = maxCast * TRAIL_SEGMENTS * 2;
  const trailPositions = new Float32Array(trailVertexCount * 3);
  const trailAlpha = new Float32Array(trailVertexCount);
  const trailIndices = [];
  for (let a = 0; a < maxCast; a++) {
    const base = a * TRAIL_SEGMENTS * 2;
    for (let j = 0; j < TRAIL_SEGMENTS - 1; j++) {
      const v0 = base + j * 2;
      const v1 = v0 + 1;
      const v2 = v0 + 2;
      const v3 = v0 + 3;
      trailIndices.push(v0, v1, v2, v2, v1, v3);
    }
  }
  const trailGeometry = new THREE.BufferGeometry();
  trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(trailAlpha, 1));
  trailGeometry.setIndex(trailIndices);
  trailGeometry.setDrawRange(0, trailIndices.length);
  const trailMesh = new THREE.Mesh(trailGeometry, materials.trail);
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 3;
  root.add(trailMesh);
  meshes.trail = trailMesh;

  /* ---------------- state ---------------- */

  let chapter = 0;
  let script = CHOREOGRAPHY[0];
  let windowStart = 0;
  let windowEnd = 78;
  let lastBeat = windowStart;
  let lastState = null;
  let lastUpdateMs = 0;
  let lastActiveInstances = 0;
  let lastMetrics = null;

  function setChapter(index) {
    const next = Math.max(0, Math.min(CHOREOGRAPHY.length - 1, Math.round(Number(index) || 0)));
    chapter = next;
    script = CHOREOGRAPHY[next];
    script.__startBeat = chapterWindow(next).start;
    const win = chapterWindow(next);
    windowStart = win.start;
    windowEnd = win.end;
    return chapter;
  }

  setChapter(0);

  /* ---------------- pure evaluation ---------------- */

  function evaluate(visualBeat) {
    const beat = Number.isFinite(visualBeat) ? visualBeat : 0;
    const allActions = preparedActions(script);
    const cast = script.cast;

    const actors = cast.map((actor) => {
      const actorActions = actionsForActor(actor, script);
      const core = coreActorState(actor, beat, actorActions);

      /* speed from a 0.15-beat finite difference — pure, no wall time */
      const prev = coreActorState(actor, beat - 0.15, actorActions);
      const speed = Math.hypot(core.x - prev.x, core.z - prev.z) / 0.15;

      /* A clash / volley leaves dust even though the column is standing. */
      let burst = 0;
      if (core.mode === 'clash' || core.mode === 'volley') burst = 1;
      if (core.lastAction && (core.lastAction.verb === 'clash' || core.lastAction.verb === 'volley')) {
        const end = core.lastAction.absoluteAtBeat + core.lastAction.duration;
        if (beat >= end) burst = Math.max(burst, 1 - clamp01((beat - end) / 2));
      }

      /* Dust also settles over two beats after the last movement. */
      let dust = burst;
      for (const back of [0, 0.5, 1, 1.5, 2]) {
        const a = coreActorState(actor, beat - back, actorActions);
        const b = coreActorState(actor, beat - back - 0.25, actorActions);
        const s = Math.hypot(a.x - b.x, a.z - b.z) / 0.25;
        const w = 1 - back / 2;
        dust = Math.max(dust, clamp01(s / 0.9) * w);
      }

      /* march trail: last three beats of the column's own centreline */
      const trail = [];
      for (let j = 0; j < TRAIL_SEGMENTS; j++) {
        const age = (j / (TRAIL_SEGMENTS - 1)) * TRAIL_SPAN_BEATS;
        const past = coreActorState(actor, beat - age, actorActions);
        trail.push({ x: past.x, z: past.z, age });
      }

      const phase = hash01(`${actor.id}-phase`) * TAU;
      const movingSpeed = clamp01(speed / 0.8);
      const marching = core.mode === 'march' || core.mode === 'retreat' || core.mode === 'clash';
      return {
        id: actor.id,
        kind: actor.kind,
        side: actor.side,
        name: actor.name,
        strength: actor.strength,
        from: actor.from,
        lon: core.lon,
        lat: core.lat,
        x: core.x,
        z: core.z,
        heading: core.heading,
        speed,
        gait: marching ? Math.sin(beat * TAU * 2.35 + phase) * movingSpeed : 0,
        gaitSpeed: marching ? movingSpeed : 0,
        phase,
        dust,
        mode: core.mode,
        trail,
        visible: actor.visible !== false,
      };
    });

    const cities = CITIES.map((city) => {
      const cityState = coreCityState(city, beat, allActions);
      const world = lonLatToWorld(city.lon, city.lat);
      return {
        id: city.id,
        n: city.n,
        kind: city.kind,
        lon: city.lon,
        lat: city.lat,
        x: world.x,
        z: world.z,
        state: cityState.state,
        holder: cityState.holder,
        bannerLower: cityState.bannerLower,
        smoke: cityState.smoke,
        smokeTarget: cityState.smokeTarget,
        since: cityState.since,
      };
    });

    return {
      beat,
      chapter,
      window: { start: windowStart, end: windowEnd },
      actors,
      cities,
    };
  }

  /* ---------------- scene application ---------------- */

  const _pos = new THREE.Vector3();
  const _scale = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _euler = new THREE.Euler();
  const _mat = new THREE.Matrix4();
  const _perp = new THREE.Vector2();
  const _color = new THREE.Color();
  const _up = new THREE.Vector3(0, 1, 0);
  const _inv = new THREE.Matrix4();
  const _depthVec = new THREE.Vector3();
  const _probe = new THREE.Vector3();
  const _viewDir = new THREE.Vector3();
  const _right = new THREE.Vector3();
  let tanHalf = Math.tan((34 * Math.PI) / 360);
  let cssHeight = 1000;
  let cosPitch = 0.8;
  let sinPitch = 0.5;
  const _screenScale = { wpp: 1, vf: 1 };

  /* Screen-pixel authoring.  The story world is 1.0 ≈ 7.8 km, so a
   * human-scaled 3D body would be monstrous.  Every figure, cloth, pole and
   * city mark is sized in CSS pixels and converted at the actor's own depth:
   *
   *   worldPerPx = 2 * depth * tan(fov / 2) / canvasCssHeight
   *
   * which is the same conversion markers.js uses. */
  function depthAt(x, y, z) {
    _depthVec.set(x, y, z).applyMatrix4(_inv);
    return -_depthVec.z;
  }

  function worldPerPxAt(x, y, z) {
    return computeScreenScale(x, y, z).wpp;
  }

  /*
   * A y-billboard's projected height depends on both the camera pitch and the
   * point's view-space y: the same 10px mark is foreshortened near the top or
   * bottom of the frame.  vf is the exact local derivative:
   *
   *   vf = cos(pitch) + viewY * sin(pitch) / depth
   *
   * worldH = px * worldPerPx / vf keeps every actor at the authored pixel
   * height even when it sits off-centre.  Clamped so edge cases cannot blow up.
   */
  function computeScreenScale(x, y, z) {
    _depthVec.set(x, y, z).applyMatrix4(_inv);
    let depth = -_depthVec.z;
    if (!Number.isFinite(depth) || depth <= camera.near) {
      depth = camera.position.distanceTo(_probe.set(x, y, z)) || 200;
      _screenScale.wpp = Math.max(1e-6, (2 * depth * tanHalf) / cssHeight);
      _screenScale.vf = Math.max(0.25, cosPitch);
      return _screenScale;
    }
    _screenScale.wpp = Math.max(1e-6, (2 * depth * tanHalf) / cssHeight);
    _screenScale.vf = Math.max(
      0.25,
      cosPitch + (_depthVec.y * sinPitch) / depth
    );
    return _screenScale;
  }

  function screenHeightWorldAt(px, x, y, z) {
    const s = computeScreenScale(x, y, z);
    return (px * s.wpp) / s.vf;
  }

  /* One soldier height for the whole cast, so near and far columns never
   * differ by the 2x the brief forbids.  The stage's framingFit() makes the
   * five shots sit at ≈135 / 79 / 42 / 24 / 12 world units:
   *   全景 13px · 远景 17px · 中景 21px · 近景 25px · 特写 29px
   * (hard cap 32px).  Figures are stylised map marks, scaled up so a massed
   * rank reads clearly at 1600×1000 instead of dissolving into loose ticks. */
  function soldierPxFromDepth(depth) {
    if (!Number.isFinite(depth) || depth >= 135) return 13;
    if (depth >= 79) return 13 + ((135 - depth) / (135 - 79)) * 4;
    if (depth >= 42) return 17 + ((79 - depth) / (79 - 42)) * 4;
    if (depth >= 24) return 21 + ((42 - depth) / (42 - 24)) * 4;
    if (depth >= 12) return 25 + ((24 - depth) / (24 - 12)) * 4;
    return 29;
  }

  function screenMetrics(soldierPx) {
    const t = clamp01((soldierPx - 13) / 17);
    return {
      soldierPx,
      /* flag cloth 20–28px wide × 28–37px high; pole 38–52px */
      polePx: 38 + t * 14,
      flagW: 20 + t * 8,
      flagH: 28 + t * 9,
      rankGapPx: 5.4 + t * 2.6,
      leadPx: 3.2 + t * 1.0,
      trailWidthPx: 18,
      /* city ring radius 10–11px, below the DOM label's 10px lift */
      cityRadiusPx: 10 + t * 1,
      cityPolePx: 14 + t * 3,
      cityFlagW: 7 + t,
      cityFlagH: 9 + t * 2,
    };
  }

  function billboardQuat(x, z, tilt = 0, roll = 0, target = _quat) {
    const yaw = Math.atan2(camera.position.x - x, camera.position.z - z);
    if (Math.abs(tilt) < 1e-5 && Math.abs(roll) < 1e-5) {
      target.setFromAxisAngle(_up, yaw);
    } else {
      _euler.set(tilt, yaw, roll, 'YXZ');
      target.setFromEuler(_euler);
    }
    return target;
  }

  function sideColor(side, target = _color) {
    target.copy(side === 'jin' ? goldColor : vermilionColor);
    return target;
  }

  function placeInstance(mesh, index, x, y, z, q, sx, sy, sz) {
    _pos.set(x, y, z);
    _scale.set(sx, sy, sz);
    _mat.compose(_pos, q, _scale);
    mesh.setMatrixAt(index, _mat);
  }

  function clearInstance(mesh, index) {
    mesh.setMatrixAt(index, zeroMatrix);
  }

  const _trailX = new Float32Array(TRAIL_SEGMENTS);
  const _trailZ = new Float32Array(TRAIL_SEGMENTS);

  function updateTrail(actors) {
    trailAlpha.fill(0);
    trailPositions.fill(0);

    for (let a = 0; a < actors.length && a < maxCast; a++) {
      const actor = actors[a];
      const base = a * TRAIL_SEGMENTS * 2;
      if (!actor.visible || actor.kind === 'envoy') continue;

      const points = actor.trail;
      for (let j = 0; j < TRAIL_SEGMENTS; j++) {
        _trailX[j] = points[j].x;
        _trailZ[j] = points[j].z;
      }

      for (let j = 0; j < TRAIL_SEGMENTS; j++) {
        const prevX = _trailX[Math.max(0, j - 1)];
        const prevZ = _trailZ[Math.max(0, j - 1)];
        const nextX = _trailX[Math.min(TRAIL_SEGMENTS - 1, j + 1)];
        const nextZ = _trailZ[Math.min(TRAIL_SEGMENTS - 1, j + 1)];
        let dx = nextX - prevX;
        let dz = nextZ - prevZ;
        const len = Math.hypot(dx, dz);
        const x = _trailX[j];
        const z = _trailZ[j];
        const yGround = sample(x, z);
        const wpp = worldPerPxAt(x, yGround, z);
        const movingHere = len / wpp >= 0.35;
        if (!movingHere) {
          dx = 0;
          dz = 1;
        } else {
          dx /= len;
          dz /= len;
        }
        _perp.set(-dz, dx);
        const age = points[j].age;
        const taper = 0.3 + 0.7 * (1 - age / TRAIL_SPAN_BEATS);
        const brush = 1 + 0.12 * Math.sin(j * 1.7 + age * 3.1 + hash01(`${actor.id}-trail`) * TAU);
        /* 8–10 screen px wide at the head, fading to a point at the tail */
        const halfWidth = TRAIL_HALF_PX * taper * brush * wpp;
        const y = yGround + 0.8 * wpp;
        const i0 = (base + j * 2) * 3;
        trailPositions[i0] = x + _perp.x * halfWidth;
        trailPositions[i0 + 1] = y;
        trailPositions[i0 + 2] = z + _perp.y * halfWidth;
        trailPositions[i0 + 3] = x - _perp.x * halfWidth;
        trailPositions[i0 + 4] = y;
        trailPositions[i0 + 5] = z - _perp.y * halfWidth;

        const fade = Math.pow(1 - age / TRAIL_SPAN_BEATS, 1.6);
        const modeFactor = actor.mode === 'retreat' ? 0.7 : 1;
        const alpha = movingHere ? fade * modeFactor : fade * 0.22 * modeFactor;
        trailAlpha[base + j * 2] = alpha;
        trailAlpha[base + j * 2 + 1] = alpha;
      }
    }

    trailGeometry.attributes.position.needsUpdate = true;
    trailGeometry.attributes.aAlpha.needsUpdate = true;
  }

  function figureCountFor(actor) {
    if (!actor || actor.kind !== 'army') return 0;
    return Math.max(24, Math.min(48, Math.round((actor.strength || 8) * 2.5)));
  }

  function rankCountFor(soldierPx) {
    if (soldierPx <= 15) return 3;
    if (soldierPx <= 20) return 4;
    return 5;
  }

  function updateArmy(actor, index, beat, metrics) {
    const x = actor.x;
    const z = actor.z;
    const isArmy = actor.kind === 'army';
    const strength = actor.strength || 8;
    const headingCos = Math.cos(actor.heading);
    const headingSin = Math.sin(actor.heading);
    const baseH = sample(x, z);
    const actorScale = computeScreenScale(x, baseH, z);
    const wpp = actorScale.wpp;
    const vf = actorScale.vf;

    /* Column length in screen px: 58–132 by strength, ± spacing by stance,
     * hard-capped at 140.  Marching opens the files; camp closes them. */
    const baseColumnPx = isArmy
      ? Math.min(132, Math.max(58, 44 + strength * 4.2))
      : 0;
    const spacingFactor =
      actor.mode === 'march' ? 1.08 : actor.mode === 'retreat' ? 1.04 : actor.mode === 'camp' ? 0.82 : 1;
    const columnPx = isArmy ? Math.min(140, baseColumnPx * spacingFactor) : 0;
    const columnWorld = columnPx * wpp;

    /* The whole column sits on one average ground height (five probes along
     * the line) so terrain bumps never make the rank bob up and down. */
    let ground = baseH;
    for (const k of [-0.5, -0.22, 0.22, 0.5]) {
      ground += sample(
        x + headingSin * k * columnWorld,
        z + headingCos * k * columnWorld
      );
    }
    ground /= 5;

    /* Banner sits at the column's centre, 10px further back — away from the
     * city label that anchors at the column's front. */
    const bannerBackPx = columnPx * 0.5 + 10;
    const bx = x - headingSin * bannerBackPx * wpp;
    const bz = z - headingCos * bannerBackPx * wpp;

    /* Banner: 30–40px pole, 16–22 × 22–30px cloth, 80% fill. */
    const polePx = metrics.polePx;
    const poleQ = billboardQuat(bx, bz, 0);
    placeInstance(
      meshes.armyPole,
      index,
      bx,
      ground + 0.8 * wpp,
      bz,
      poleQ,
      2.0 * wpp,
      (polePx * wpp) / vf,
      1
    );

    const tiltBase =
      actor.mode === 'clash' ? 0.2 : actor.mode === 'retreat' ? -0.12 : actor.mode === 'march' ? 0.06 : 0;
    const windPhase = hash01(`${actor.id}-wind`) * TAU;
    const moving = actor.mode === 'march' || actor.mode === 'retreat' || actor.mode === 'clash';
    const wind = (moving ? 0.14 : 0.04) * Math.sin(beat * 3.3 + windPhase);
    const roll = (moving ? 0.11 : 0.035) * Math.sin(beat * 2.7 + windPhase * 1.7);
    const flagQ = billboardQuat(bx, bz, tiltBase + wind, roll);
    const flagScale = moving ? 1.06 : 1;
    placeInstance(
      meshes.armyFlag,
      index,
      bx,
      ground + (polePx + 0.3) * wpp + actor.gait * 0.8 * wpp,
      bz,
      flagQ,
      (metrics.flagW / 0.91) * flagScale * wpp,
      ((metrics.flagH / 0.92) * flagScale * wpp) / vf,
      1
    );
    meshes.armyFlag.setColorAt(index, sideColor(actor.side, _color));

    /* Flanking pennants along the column: a marching column reads as a body
     * of troops, not a lone standard sliding across the terrain. */
    const pennantBase = index * PENNANTS_PER_ACTOR;
    const rankCount = rankCountFor(metrics.soldierPx);
    const halfSpread = ((rankCount - 1) / 2) * metrics.rankGapPx;
    if (isArmy && columnPx > 0) {
      for (let p = 0; p < PENNANTS_PER_ACTOR; p++) {
        const pi = pennantBase + p;
        const forwardPx = -columnPx * (0.06 + p * 0.86);
        const lateralPx = (p % 2 === 0 ? -1 : 1) * (halfSpread + 1.2);
        const px = x + (lateralPx * headingCos + forwardPx * headingSin) * wpp;
        const pz = z + (-lateralPx * headingSin + forwardPx * headingCos) * wpp;
        const pg = sample(px, pz);
        const pScale = computeScreenScale(px, pg, pz);
        const ppole = metrics.polePx * 0.58;
        const pWind = (moving ? 0.1 : 0.03) * Math.sin(beat * 3.2 + windPhase + p * 1.3);
        const pRoll = (moving ? 0.08 : 0.025) * Math.sin(beat * 2.6 + windPhase + p * 1.1);
        const pTilt = tiltBase * 0.7 + pWind;
        placeInstance(
          meshes.armyPennantPole,
          pi,
          px,
          pg + 0.8 * pScale.wpp,
          pz,
          billboardQuat(px, pz, 0),
          1.6 * pScale.wpp,
          (ppole * pScale.wpp) / pScale.vf,
          1
        );
        placeInstance(
          meshes.armyPennant,
          pi,
          px,
          pg + (ppole + 0.2) * pScale.wpp + actor.gait * 0.5 * pScale.wpp,
          pz,
          billboardQuat(px, pz, pTilt, pRoll),
          (metrics.flagW * 0.54) * pScale.wpp,
          ((metrics.flagH * 0.54) * pScale.wpp) / pScale.vf,
          1
        );
        meshes.armyPennant.setColorAt(pi, sideColor(actor.side, _color));
      }
    } else {
      for (let p = 0; p < PENNANTS_PER_ACTOR; p++) {
        clearInstance(meshes.armyPennantPole, pennantBase + p);
        clearInstance(meshes.armyPennant, pennantBase + p);
      }
    }

    /* Figures: a massed block of ink soldiers — 3 ranks at 全景, 4 at 中景,
     * 5 in 近景/特写, files staggered quincunx-style so the formation reads as
     * a marching body of troops instead of a dotted line. */
    const figCount = figureCountFor(actor);
    const baseFig = index * FIGURES_PER_ACTOR;
    let slot = 0;

    if (figCount > 0) {
      const rankCounts = [0, 0, 0, 0, 0];
      for (let f = 0; f < figCount; f++) rankCounts[f % rankCount]++;
      const soldierPx = metrics.soldierPx;
      const strokeH = Math.max(11, soldierPx * 0.98);
      const rankGap = metrics.rankGapPx * (actor.mode === 'camp' ? 0.78 : 1);
      const leanRad =
        actor.mode === 'march'
          ? (6 * Math.PI) / 180
          : actor.mode === 'retreat'
            ? (4 * Math.PI) / 180
            : actor.mode === 'clash'
              ? (2 * Math.PI) / 180
              : 0;
      const tanLean = Math.tan(leanRad);
      const rightX = _right.x;
      const rightZ = _right.z;

      for (let rank = 0; rank < rankCount; rank++) {
        const count = rankCounts[rank];
        const lateralBase = (rank - (rankCount - 1) / 2) * rankGap;
        for (let file = 0; file < count; file++) {
          const meshIndex = baseFig + slot;
          slot += 1;
          if (slot > FIGURES_PER_ACTOR) break;

          const t = count <= 1 ? 0.5 : (file + (rank % 2) * 0.5) / (count - 0.5);
          const filePhase = actor.phase + file * 0.82 + rank * 0.46;
          const stepWave = Math.sin(beat * TAU * 2.35 + filePhase);
          const stepSway = Math.cos(beat * TAU * 1.175 + filePhase);
          const stepShuffle = Math.sin(beat * TAU * 2.35 + filePhase - 0.95);
          const bobPx = actor.gait * stepWave * (1.5 + hash01(`${actor.id}-fb-${rank}-${file}`) * 0.9);
          const swayPx = actor.gait * stepSway * 1.25;
          const shufflePx = actor.gait * stepShuffle * 0.9;
          const clashScatter =
            actor.mode === 'clash'
              ? (hash01(`${actor.id}-clash-${rank}-${file}`) - 0.5) *
                5.0 *
                Math.abs(Math.sin(beat * TAU * 1.7 + filePhase))
              : 0;
          const lateralPx =
            lateralBase +
            (hash01(`${actor.id}-fx-${rank}-${file}`) - 0.5) * 1.3 +
            swayPx +
            clashScatter;
          const forwardPx =
            -t * columnPx +
            (hash01(`${actor.id}-fz-${rank}-${file}`) - 0.5) * 2.2 +
            shufflePx -
            clashScatter * 0.7;

          const wx = x + (lateralPx * headingCos + forwardPx * headingSin) * wpp;
          const wz = z + (-lateralPx * headingSin + forwardPx * headingCos) * wpp;
          const figScale = computeScreenScale(wx, ground, wz);
          const figWpp = figScale.wpp;
          const figVf = figScale.vf;

          const hPx =
            strokeH *
            (0.92 + hash01(`${actor.id}-fh-${rank}-${file}`) * 0.14) *
            (1 + 0.05 * actor.gait * stepWave);
          /* 3.0–5.2px visible shaft width, scaled with the 13–30px height */
          const wPx = Math.min(
            5.6,
            (3.0 + ((soldierPx - 13) / 17) * 2.0) *
              (0.92 + hash01(`${actor.id}-fw-${rank}-${file}`) * 0.16)
          );
          const noisePx =
            (hash01(`${actor.id}-fy-${rank}-${file}`) - 0.5) * 4.4;

          const y = ground + (noisePx * figWpp) / figVf + (bobPx * figWpp) / figVf;
          /* texture: silhouette spans 67.5% of width, 93.6% of height */
          const planeW = (wPx / 0.675) * figWpp;
          const planeH = ((hPx / 0.936) * figWpp) / figVf;

          /* Sheared billboard: local Y leans toward the heading by ≤4°, so a
           * marching file visibly leans into the direction of travel. */
          _mat.set(
            rightX * planeW, headingSin * tanLean * planeH, 0, wx,
            0, planeH, 0, y,
            rightZ * planeW, headingCos * tanLean * planeH, 1, wz,
            0, 0, 0, 1
          );
          meshes.figureBody.setMatrixAt(meshIndex, _mat);

          const tipLift = (hPx * 1.0 * figWpp) / figVf;
          const tipX = wx + rightX * 0.22 * planeW + headingSin * tanLean * tipLift;
          const tipZ = wz + rightZ * 0.22 * planeW + headingCos * tanLean * tipLift;
          placeInstance(
            meshes.figureTip,
            meshIndex,
            tipX,
            y + tipLift,
            tipZ,
            billboardQuat(tipX, tipZ, 0),
            2.4 * figWpp,
            (2.8 * figWpp) / figVf,
            1
          );
          meshes.figureTip.setColorAt(meshIndex, sideColor(actor.side, _color));
        }
      }
    }

    for (let f = slot; f < FIGURES_PER_ACTOR; f++) {
      clearInstance(meshes.figureBody, baseFig + f);
      clearInstance(meshes.figureTip, baseFig + f);
    }

    /* Leading dot: 2.5–3px in the side colour, 5.5px ahead of the front rank. */
    const leadMoving = isArmy && (actor.mode === 'march' || actor.mode === 'retreat');
    if (leadMoving) {
      const leadOffsetPx = 7.5;
      const lx = x + headingSin * leadOffsetPx * wpp;
      const lz = z + headingCos * leadOffsetPx * wpp;
      const ly = ground + (metrics.leadPx * 0.55 * wpp) / vf + actor.gait * 0.8 * wpp;
      const pulse = 1 + 0.18 * Math.sin(beat * TAU * 2.35 + actor.phase);
      const leadSize = metrics.leadPx * pulse;
      const lq = billboardQuat(lx, lz, 0);
      placeInstance(
        meshes.leadDot,
        index,
        lx,
        ly,
        lz,
        lq,
        leadSize * wpp,
        (leadSize * wpp) / vf,
        1
      );
      meshes.leadDot.setColorAt(index, sideColor(actor.side, _color));
    } else {
      clearInstance(meshes.leadDot, index);
    }

    /* Dust: a soft ink plume trails the whole column, visible from 全景 to
     * 特写 (scaled with the column's screen size), strongest while marching. */
    const baseDust = index * DUST_PER_ACTOR;
    const dust = clamp01(actor.dust || 0);
    const showDust = isArmy && dust >= 0.01;
    const dustScale = 0.85 + clamp01((metrics.soldierPx - 13) / 17) * 0.95;
    for (let p = 0; p < DUST_PER_ACTOR; p++) {
      const di = baseDust + p;
      if (!showDust) {
        clearInstance(meshes.dust, di);
        continue;
      }
      const phase = hash01(`${actor.id}-dust-${p}`);
      const age = fract(beat * 0.72 + phase + p / DUST_PER_ACTOR);
      const spreadPx =
        (hash01(`${actor.id}-spread-${p}`) - 0.5) * (4.0 + age * 12.0) +
        actor.gait * 1.8;
      const backPx =
        columnPx * (0.18 + hash01(`${actor.id}-back-${p}`) * 0.72) +
        age * (18 + columnPx * 0.3);
      const dx = x - headingSin * backPx * wpp - headingCos * spreadPx * wpp;
      const dz = z - headingCos * backPx * wpp + headingSin * spreadPx * wpp;
      const dy = ground + ((1.4 + age * 5.0) * wpp) / vf;
      const q = billboardQuat(dx, dz, 0);
      const sizePx =
        (4.2 + age * 5.6) * (0.68 + 0.32 * dust) * dustScale * (1 - age * 0.22);
      placeInstance(
        meshes.dust,
        di,
        dx,
        dy,
        dz,
        q,
        sizePx * wpp,
        (sizePx * wpp) / vf,
        1
      );
    }
  }

  function updateCity(city, index, beat, metrics) {
    const h = sample(city.x, city.z);
    const cityScale = computeScreenScale(city.x, h, city.z);
    const wpp = cityScale.wpp;
    const vf = cityScale.vf;
    const q = billboardQuat(city.x, city.z, 0);

    /* 10–11px radius glyph.  The painted ring occupies 66.25% of the texture,
     * so the plane is enlarged to make the visible radius match the brief.
     * Its top sits at the label baseline, never over it. */
    const CITY_RING_FILL = 21.2 / 32;
    const glyphPx = (metrics.cityRadiusPx * 2) / CITY_RING_FILL;
    meshes.cityGlyph.setColorAt(index, glyphColors[city.state] || glyphColors['安']);
    placeInstance(
      meshes.cityGlyph,
      index,
      city.x,
      h + 0.7 * wpp,
      city.z,
      q,
      glyphPx * wpp,
      (glyphPx * wpp) / vf,
      1
    );

    /* Small banner tucked below-left of the city mark, clear of the DOM
     * label which sits 10px above the anchor. */
    const bx = city.x - 11 * wpp;
    const bz = city.z + 11 * wpp;
    const lower = clamp01(city.bannerLower);
    const bq = billboardQuat(bx, bz, lower * 0.32);
    const polePx = metrics.cityPolePx * (1 - lower * 0.45);
    placeInstance(meshes.cityPole, index, bx, h + 0.5 * wpp, bz, bq, 2.0 * wpp, (polePx * wpp) / vf, 1);
    const flagHpx = metrics.cityFlagH * (1 - lower * 0.6);
    placeInstance(
      meshes.cityFlag,
      index,
      bx,
      h + ((polePx + 0.3) * wpp) / vf,
      bz,
      bq,
      (metrics.cityFlagW / 0.91) * wpp,
      ((flagHpx / 0.92) * wpp) / vf,
      1
    );
    meshes.cityFlag.setColorAt(index, sideColor(city.holder, _color));

    /* 8 × 3px gate tick: 安 gold · 围 vermilion · 破 ink · 降 silk */
    meshes.cityGate.setColorAt(index, gateColors[city.state] || gateColors['安']);
    placeInstance(
      meshes.cityGate,
      index,
      city.x,
      h + 0.8 * wpp,
      city.z,
      q,
      8 * wpp,
      (3 * wpp) / vf,
      1
    );

    /* 3–6px ink smoke, 3-6 puffs. */
    const smokeTarget = clamp01(city.smoke || 0);
    const puffs =
      city.state === '破' ? 6 : city.state === '围' ? 4 : city.state === '降' ? 2 : 0;
    const base = index * SMOKE_PER_CITY;
    for (let p = 0; p < SMOKE_PER_CITY; p++) {
      const si = base + p;
      if (p >= puffs || smokeTarget < 0.01) {
        clearInstance(meshes.smoke, si);
        continue;
      }
      const phase = hash01(`${city.id}-smoke-${p}`);
      const age = fract(beat * 0.34 + phase + p / SMOKE_PER_CITY);
      const jx = (hash01(`${city.id}-smoke-j-${p}`) - 0.5) * 10;
      const jz = (hash01(`${city.id}-smoke-k-${p}`) - 0.5) * 10;
      const dx = city.x + jx * wpp;
      const dz = city.z + jz * wpp;
      const dy = h + ((3 + age * 26) * wpp) / vf;
      const qs = billboardQuat(dx, dz, 0);
      const sizePx = (3 + age * 3) * (0.6 + 0.4 * smokeTarget) * smokeTarget;
      placeInstance(
        meshes.smoke,
        si,
        dx,
        dy,
        dz,
        qs,
        sizePx * wpp,
        (sizePx * wpp) / vf,
        1
      );
    }
  }

  function update(dt, visualBeat) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const beat = Number.isFinite(visualBeat) ? visualBeat : lastBeat;
    const state = evaluate(beat);
    let activeInstances = 0;

    /* Camera basis for screen-px sizing.  The canvas CSS height is the same
     * denominator markers.js uses; with it, 9px stays 9px at every shot. */
    camera.updateMatrixWorld();
    _inv.copy(camera.matrixWorld).invert();
    camera.getWorldDirection(_viewDir);
    cosPitch = Math.max(0.32, Math.hypot(_viewDir.x, _viewDir.z));
    sinPitch = Math.abs(_viewDir.y);
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    _right.y = 0;
    if (_right.lengthSq() > 1e-8) _right.normalize();
    tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    cssHeight =
      (renderer && renderer.domElement && renderer.domElement.clientHeight) ||
      (typeof window !== 'undefined' && window.innerHeight) ||
      1000;

    const actors = state.actors;
    let depthSum = 0;
    let depthCount = 0;
    for (const actor of actors) {
      const h = sample(actor.x, actor.z);
      const d = depthAt(actor.x, h, actor.z);
      if (Number.isFinite(d) && d > 0) {
        depthSum += d;
        depthCount += 1;
      }
    }
    const avgDepth = depthCount ? depthSum / depthCount : 200;
    const metrics = screenMetrics(soldierPxFromDepth(avgDepth));
    metrics.avgDepth = avgDepth;
    metrics.cosPitch = cosPitch;

    for (let i = 0; i < maxCast; i++) {
      if (i < actors.length) {
        const actor = actors[i];
        updateArmy(actor, i, beat, metrics);
        const figCount = figureCountFor(actor);
        activeInstances += 2 + PENNANTS_PER_ACTOR * 2 + figCount * 2; /* main flag, pennants, figures */
        if (actor.kind === 'army' && (actor.mode === 'march' || actor.mode === 'retreat')) {
          activeInstances += 1; /* lead dot */
        }
        if (actor.kind === 'army' && clamp01(actor.dust || 0) >= 0.01) {
          activeInstances += DUST_PER_ACTOR;
        }
      } else {
        clearInstance(meshes.armyPole, i);
        clearInstance(meshes.armyFlag, i);
        for (let p = 0; p < PENNANTS_PER_ACTOR; p++) {
          clearInstance(meshes.armyPennantPole, i * PENNANTS_PER_ACTOR + p);
          clearInstance(meshes.armyPennant, i * PENNANTS_PER_ACTOR + p);
        }
        clearInstance(meshes.leadDot, i);
        for (let p = 0; p < DUST_PER_ACTOR; p++) clearInstance(meshes.dust, i * DUST_PER_ACTOR + p);
        for (let f = 0; f < FIGURES_PER_ACTOR; f++) {
          clearInstance(meshes.figureBody, i * FIGURES_PER_ACTOR + f);
          clearInstance(meshes.figureTip, i * FIGURES_PER_ACTOR + f);
        }
      }
    }

    for (let i = 0; i < maxCities; i++) {
      updateCity(state.cities[i], i, beat, metrics);
      activeInstances += 4; /* glyph + pole + flag + gate */
      const city = state.cities[i];
      const puffs =
        city.state === '破' ? 6 : city.state === '围' ? 4 : city.state === '降' ? 2 : 0;
      if ((city.smoke || 0) >= 0.01) activeInstances += puffs;
    }

    updateTrail(actors);

    meshes.armyPole.instanceMatrix.needsUpdate = true;
    meshes.armyFlag.instanceMatrix.needsUpdate = true;
    if (meshes.armyFlag.instanceColor) meshes.armyFlag.instanceColor.needsUpdate = true;
    meshes.armyPennantPole.instanceMatrix.needsUpdate = true;
    meshes.armyPennant.instanceMatrix.needsUpdate = true;
    if (meshes.armyPennant.instanceColor) meshes.armyPennant.instanceColor.needsUpdate = true;
    meshes.leadDot.instanceMatrix.needsUpdate = true;
    if (meshes.leadDot.instanceColor) meshes.leadDot.instanceColor.needsUpdate = true;
    meshes.figureBody.instanceMatrix.needsUpdate = true;
    meshes.figureTip.instanceMatrix.needsUpdate = true;
    if (meshes.figureTip.instanceColor) meshes.figureTip.instanceColor.needsUpdate = true;
    meshes.dust.instanceMatrix.needsUpdate = true;
    meshes.cityGlyph.instanceMatrix.needsUpdate = true;
    if (meshes.cityGlyph.instanceColor) meshes.cityGlyph.instanceColor.needsUpdate = true;
    meshes.cityGate.instanceMatrix.needsUpdate = true;
    if (meshes.cityGate.instanceColor) meshes.cityGate.instanceColor.needsUpdate = true;
    meshes.cityPole.instanceMatrix.needsUpdate = true;
    meshes.cityFlag.instanceMatrix.needsUpdate = true;
    if (meshes.cityFlag.instanceColor) meshes.cityFlag.instanceColor.needsUpdate = true;
    meshes.smoke.instanceMatrix.needsUpdate = true;

    lastBeat = beat;
    lastState = state;
    lastActiveInstances = activeInstances;
    lastMetrics = metrics;
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0;
    lastUpdateMs = t1 - t0;
    return state;
  }

  function setBeat(visualBeat) {
    return update(0, visualBeat);
  }

  function measureScreenSizes() {
    if (!lastState || !lastMetrics) return null;
    const cssWidth =
      (renderer && renderer.domElement && renderer.domElement.clientWidth) ||
      (typeof window !== 'undefined' && window.innerWidth) ||
      1600;
    const h = cssHeight || 1000;
    const projectPx = (x, y, z) => {
      _probe.set(x, y, z).project(camera);
      return {
        x: (_probe.x * 0.5 + 0.5) * cssWidth,
        y: (-_probe.y * 0.5 + 0.5) * h,
      };
    };
    const rows = lastState.actors.map((actor) => {
      const ground = sample(actor.x, actor.z);
      const wpp = worldPerPxAt(actor.x, ground, actor.z);
      const p0 = projectPx(actor.x, ground, actor.z);
      const p1 = projectPx(
        actor.x,
        ground + screenHeightWorldAt(lastMetrics.soldierPx, actor.x, ground, actor.z),
        actor.z
      );

      const strength = actor.strength || 8;
      const baseColumnPx =
        actor.kind === 'army' ? Math.min(132, Math.max(58, 44 + strength * 4.2)) : 0;
      const spacingFactor =
        actor.mode === 'march' ? 1.08 : actor.mode === 'retreat' ? 1.04 : actor.mode === 'camp' ? 0.82 : 1;
      const columnPx = actor.kind === 'army' ? Math.min(140, baseColumnPx * spacingFactor) : 0;
      const bannerBackPx = columnPx * 0.5 + 10;
      const bx = actor.x - Math.sin(actor.heading) * bannerBackPx * wpp;
      const bz = actor.z - Math.cos(actor.heading) * bannerBackPx * wpp;
      const bannerGround = sample(bx, bz);
      const bannerWpp = worldPerPxAt(bx, bannerGround, bz);
      const poleBase = bannerGround + 0.8 * bannerWpp;
      const poleTop =
        poleBase + screenHeightWorldAt(lastMetrics.polePx, bx, bannerGround, bz);
      const poleBasePx = projectPx(bx, poleBase, bz);
      const poleTopPx = projectPx(bx, poleTop, bz);
      const clothTop = projectPx(bx, poleTop, bz);
      const clothBottom = projectPx(
        bx,
        poleTop - screenHeightWorldAt(lastMetrics.flagH, bx, bannerGround, bz),
        bz
      );

      const tail = projectPx(
        actor.x - Math.sin(actor.heading) * columnPx * wpp,
        ground,
        actor.z - Math.cos(actor.heading) * columnPx * wpp
      );
      const columnDelta = Math.hypot(tail.x - p0.x, tail.y - p0.y);

      /* trail head width, projected on screen */
      const head = actor.trail[0];
      const next = actor.trail[1];
      let dx = next.x - head.x;
      let dz = next.z - head.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-9) {
        dx = 0;
        dz = 1;
      } else {
        dx /= len;
        dz /= len;
      }
      const perpX = -dz;
      const perpZ = dx;
      const trailWpp = worldPerPxAt(head.x, ground, head.z);
      const half = TRAIL_HALF_PX * 1.05 * trailWpp;
      const a = projectPx(head.x + perpX * half, ground, head.z + perpZ * half);
      const b = projectPx(head.x - perpX * half, ground, head.z - perpZ * half);
      const trailPx = Math.hypot(a.x - b.x, a.y - b.y);

      return {
        id: actor.id,
        soldierPx: Math.abs(p1.y - p0.y),
        flagClothPx: Math.abs(clothBottom.y - clothTop.y),
        polePx: Math.abs(poleTopPx.y - poleBasePx.y),
        columnPx: actor.kind === 'army' ? columnDelta : 0,
        trailPx,
        worldPerPx: wpp,
      };
    });
    return {
      cssHeight: h,
      fov: camera.fov,
      avgDepth: lastMetrics.avgDepth,
      cosPitch: lastMetrics.cosPitch,
      trailOpacity: 0.5,
      metrics: { ...lastMetrics },
      maxSoldierPx: Math.max(0, ...rows.map((r) => r.soldierPx)),
      maxFlagClothPx: Math.max(0, ...rows.map((r) => r.flagClothPx)),
      maxPolePx: Math.max(0, ...rows.map((r) => r.polePx)),
      maxColumnPx: Math.max(0, ...rows.map((r) => r.columnPx)),
      maxTrailPx: Math.max(0, ...rows.map((r) => r.trailPx)),
      actors: rows,
    };
  }

  function getStats() {
    let instances = 0;
    for (const mesh of Object.values(meshes)) {
      if (mesh && mesh.isInstancedMesh) instances += mesh.count;
    }
    const drawCalls =
      1 + /* trail */
      1 + /* dust */
      1 + /* smoke */
      1 + /* city glyph */
      1 + /* city gate */
      1 + /* city pole */
      1 + /* city flag */
      1 + /* army pole */
      1 + /* army flag */
      1 + /* pennant pole */
      1 + /* pennant flag */
      1 + /* lead dot */
      1 + /* figure body */
      1; /* figure tip */
    return {
      chapter,
      beat: lastBeat,
      actors: lastState ? lastState.actors.length : script.cast.length,
      cities: lastState ? lastState.cities.length : CITIES.length,
      instances,
      instancesActive: lastActiveInstances,
      drawCalls,
      trailVertices: trailVertexCount,
      updateMs: Number(lastUpdateMs.toFixed(3)),
      figuresPerActor: FIGURES_PER_ACTOR,
      dustPerActor: DUST_PER_ACTOR,
      metrics: lastMetrics ? { ...lastMetrics } : null,
    };
  }

  function dispose() {
    scene.remove(root);
    if (trailMesh) {
      trailMesh.geometry.dispose();
      materials.trail.dispose();
    }
    for (const geo of Object.values(geometries)) geo.dispose();
    for (const tex of Object.values(textures)) tex.dispose();
    for (const mat of Object.values(materials)) mat.dispose();
  }

  /* Prime the pool so a paused first frame never shows stale transforms. */
  update(0, windowStart);

  return {
    setChapter,
    setBeat,
    evaluate,
    update,
    getActors: () => (lastState ? lastState.actors : evaluate(lastBeat).actors),
    getCities: () => (lastState ? lastState.cities : evaluate(lastBeat).cities),
    getState: () => lastState,
    getStats,
    getMetrics: () => (lastMetrics ? { ...lastMetrics } : null),
    measureScreenSizes,
    getScript: () => script,
    getChapter: () => chapter,
    getBeat: () => lastBeat,
    getWindow: () => ({ start: windowStart, end: windowEnd }),
    dispose,
  };
}

export default createStoryLayer;
