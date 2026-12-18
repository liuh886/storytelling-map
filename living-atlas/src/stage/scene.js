/*
 * v5 活舆图 stage: silk ground + real DEM + shader-authored 青绿 painting,
 * plus the Act 1 narrative ink overlay (territories, rivers, 1619 routes).
 *
 * Camera: the §6.2 five-shot language, with an aspect fit for landscape and
 * a dedicated portrait composition that fills the 390x844 height and crops
 * the sides. The playback clock lives in main.js; this file only flies the
 * camera to a shot / chapter focus.
 */

import * as THREE from 'three';
import { TW, TD, GEO, W, D } from '../data/geo.js';
import { TOKENS, buildPalette, srgb } from './palette.js';
import {
  TERRAIN_VERT,
  TERRAIN_FRAG,
  SHADOW_FRAG,
  SHADOW_BLUR_FRAG,
  SILK_VERT,
  SILK_FRAG,
  POST_VERT,
  POST_FRAG,
} from './shaders.js';
import { TERRS, MING_POLY } from './narrative.js';
import { createInkOverlay } from './ink-overlay.js';
import { createAtmosphere } from './atmosphere.js';

const DEG = Math.PI / 180;
const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* §6.2 — pitch / fov / duration. Distances are the relative language.
 * 近景/特写 use the grazing band (24–32°) so ridges and walls silhouette;
 * 全景/远景/中景 are unchanged. The original close pitches stay available
 * for stage.setGrazingEnabled(false). */
const SHOTS = [
  { name: '全景', distance: 2.40, pitch: 58, fov: 30, duration: 2600, arc: 0.060 },
  { name: '远景', distance: 1.40, pitch: 52, fov: 32, duration: 2200, arc: 0.040 },
  { name: '中景', distance: 0.75, pitch: 46, fov: 34, duration: 1800, arc: 0.030 },
  { name: '近景', distance: 0.42, pitch: 29, fov: 36, duration: 1400, arc: 0.020 },
  { name: '特写', distance: 0.22, pitch: 26, fov: 38, duration: 1100, arc: 0.015 },
];
const BASE_CLOSE_PITCH = { 3: 40, 4: 34 };

/* Portrait: 全景 is the one true overview — it must hold the seven key cities
 * (赫图阿拉 沈阳 辽阳 抚顺 开原 铁岭 宁远) inside 390 x 844, so it widens and
 * centres on their bbox instead of following the chapter focus. From 远景 on
 * the composition returns to filling the height at the chapter focus. */
const PORTRAIT_OVERVIEW = { x: -7, z: 3 };
const PORTRAIT_PITCH = [58, 44, 42, 30, 26];
const BASE_PORTRAIT_CLOSE_PITCH = { 3: 38, 4: 34 };
const PORTRAIT_DIST = [1.62, 0.50, 0.36, 0.28, 0.22];
const PORTRAIT_FOCUS = [0.80, 0.90, 1.0, 1.0, 1.0];

const EXAG = [1.75, 1.33, 1.16, 1.0, 1.0];
const DETAIL = [0.0, 0.30, 0.60, 0.85, 1.0];

/*
 * 开场（docs/DIRECTOR.md §5）：16 个前奏拍 @ 60 BPM，1 拍 = 1 秒。
 *   beat 0–3   bare silk (concealed)
 *   beat 3–12  scroll unfurls left → right
 *   beat 4–12  terrain relief 0 → normal
 *   beat 6–13  ink overlay 0 → 1
 *   beat 13–16 rod leaves frame, camera settles to 全景
 * All values are 0..1 fractions of the 16-beat prelude.
 */
const OPENING_BEATS = 16;
const OPENING_BEAT_REVEAL_START = 3;
const OPENING_BEAT_REVEAL_END = 12;
const OPENING_BEAT_RISE_START = 4;
const OPENING_BEAT_RISE_END = 12;
const OPENING_BEAT_INK_START = 6;
const OPENING_BEAT_INK_END = 13;
const OPENING_BEAT_ROD_LEAVE = 13;
const OPENING_ROD_EXIT = 0.12; /* fraction of viewport the rod travels off-frame */

const ANCHOR = { x: 0, z: -3.5 };
const FOCUS_WEIGHT = [0, 0.50, 0.78, 0.95, 1.0];

const YAW_ANCHOR = -0.12;
const YAW_LIMIT = 20 * DEG;
const PITCH_MIN = 24;
const PITCH_MAX = 64;
const ZOOM_MIN = 0.65;
const ZOOM_MAX = 1.35;
const DPR_CAP = 1.25;

function cubicBezierEase(x1, y1, x2, y2) {
  const A = (a1, a2) => 1 - 3 * a2 + 3 * a1;
  const B = (a1, a2) => 3 * a2 - 6 * a1;
  const C = (a1) => 3 * a1;
  const calc = (t, a1, a2) => ((A(a1, a2) * t + B(a1, a2)) * t + C(a1)) * t;
  const slope = (t, a1, a2) => 3 * A(a1, a2) * t * t + 2 * B(a1, a2) * t + C(a1);
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const s = slope(t, x1, x2);
      if (Math.abs(s) < 1e-6) break;
      t -= (calc(t, x1, x2) - x) / s;
      if (t < 0 || t > 1) {
        t = x;
        break;
      }
    }
    return calc(t, y1, y2);
  };
}

const easeCamera = cubicBezierEase(0.65, 0.02, 0.23, 1);

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function smooth01(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function hex(bytes) {
  return '#' + bytes.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function median(values) {
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function createStage(canvas, terrain, options = {}) {
  const onTransitionStart = options.onTransitionStart || (() => {});
  const onTransitionEnd = options.onTransitionEnd || (() => {});
  /* One shared rAF: the DOM label layer and marker kit tick inside the stage's
   * existing loop instead of starting a competing loop. Called after the
   * camera update and before render, so marker transforms land this frame. */
  const onFrame = typeof options.onFrame === 'function' ? options.onFrame : null;
  const palette = buildPalette(1.0);

  /* Cast shadows multiply toward the cool ink token, normalised to a mid
   * luminance so the tint stays a shade on top of the mineral colours. The
   * relative floor (uShadowFloor) keeps shadowed faces above the
   * ART_DIRECTION §3.2 luminance floor (#6f7f70 vs. the plain ≈ 0.55). */
  const shadowLuma =
    0.2126 * palette.shadowInk.x + 0.7152 * palette.shadowInk.y + 0.0722 * palette.shadowInk.z;
  const shadowTint = palette.shadowInk.clone().multiplyScalar(0.46 / Math.max(shadowLuma, 1e-4));

  /*
   * Opening reveal state. Defaults are the finished state, so a page load that
   * never presses play still shows the full map (the reveal only runs while
   * the prelude clock is live). Every field lands exactly on its neutral value
   * at t = 1, so the opening leaves no residue in uniforms or DOM.
   */
  let openingT = 1;
  let openingHeight = 1; /* terrain display height factor: 0 flat … 1 normal */
  let openingReveal = 1; /* 0 concealed … 1 fully revealed left → right */
  let openingInk = 1; /* ink-overlay opacity */
  let openingLift = 0; /* extra distance / pitch used while settling */
  let openingRod = null;
  let rodVisible = false;
  let lastClip = null;
  let lastRodX = null;
  let lastInkOpacity = null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0xf3efe6, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3efe6);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 4200);

  /* ---------------- silk ground ---------------- */
  const silkUniforms = {
    uSilk: { value: palette.silk },
    uSilkDeep: { value: palette.silkDeep },
    uCamPos: { value: new THREE.Vector3() },
    uDpr: { value: renderer.getPixelRatio() },
    uFocusPx: { value: new THREE.Vector2() },
    uViewportPx: { value: new THREE.Vector2(1, 1) },
    uLightTint: { value: new THREE.Vector3(1, 1, 1) },
    uExposure: { value: 1 },
    uContrast: { value: 1 },
  };
  const silkMaterial = new THREE.ShaderMaterial({
    vertexShader: SILK_VERT,
    fragmentShader: SILK_FRAG,
    uniforms: silkUniforms,
    depthWrite: true,
  });
  const silkGeometry = new THREE.PlaneGeometry(4200, 4200, 1, 1);
  silkGeometry.rotateX(-Math.PI / 2);
  const silkGround = new THREE.Mesh(silkGeometry, silkMaterial);
  silkGround.position.y = -1.45;
  silkGround.renderOrder = 0;
  scene.add(silkGround);

  /* ---------------- territory fill mask ---------------- */
  function createTerritoryMask() {
    const c = document.createElement('canvas');
    c.width = terrain.width;
    c.height = terrain.height;
    const cx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.flipY = true;
    tex.needsUpdate = true;

    function drawPoly(poly, color) {
      cx.beginPath();
      poly.forEach(([sx, sy], i) => {
        const px = ((W(sx) + TW * 0.5) / TW) * c.width;
        const py = (0.5 + D(sy) / TD) * c.height;
        if (i === 0) cx.moveTo(px, py);
        else cx.lineTo(px, py);
      });
      cx.closePath();
      cx.fillStyle = color;
      cx.fill();
    }

    function update(terr) {
      cx.clearRect(0, 0, c.width, c.height);
      drawPoly(MING_POLY, '#00ff00');
      drawPoly(TERRS[Math.min(TERRS.length - 1, Math.max(0, terr))], '#ff0000');
      tex.needsUpdate = true;
    }

    return { texture: tex, update };
  }
  const territory = createTerritoryMask();
  territory.update(0);

  /* ---------------- terrain ---------------- */
  /*
   * Marching texture: a 1/8, single-channel, average-pooled copy of the
   * display height (large landforms only). The R8 UNORM path is the cheapest
   * sampling path; the 8-bit height is fine because the march only needs
   * landform-scale silhouettes, and the penumbra absorbs the quantization.
   */
  const SHADOW_MIN_H = -0.6;
  const SHADOW_MAX_H = 4.0;
  function buildShadowHeightTexture() {
    /* Coarse 1/8 grid: only landforms, not pebble relief, cast. At grazing sun
     * small bumps would otherwise stipple the whole plain with false shadow. */
    const step = 8;
    const sw = Math.max(1, Math.floor(terrain.width / step));
    const sh = Math.max(1, Math.floor(terrain.height / step));
    const data = new Uint8Array(sw * sh);
    const span = SHADOW_MAX_H - SHADOW_MIN_H;
    for (let r = 0; r < sh; r++) {
      for (let c = 0; c < sw; c++) {
        /* Average, not max: at grazing sun a max-pooled cell raises the
         * sampled surface above the true one and creates false self-shadow. */
        let sum = 0;
        let count = 0;
        for (let dy = 0; dy < step; dy++) {
          const rr = Math.min(terrain.height - 1, r * step + dy);
          for (let dx = 0; dx < step; dx++) {
            const cc = Math.min(terrain.width - 1, c * step + dx);
            sum += terrain.heights[rr * terrain.width + cc];
            count += 1;
          }
        }
        const q = Math.min(1, Math.max(0, (sum / count - SHADOW_MIN_H) / span));
        data[r * sw + c] = Math.round(q * 255);
      }
    }
    const tex = new THREE.DataTexture(data, sw, sh, THREE.RedFormat, THREE.UnsignedByteType);
    /* Linear gives the march a continuous height surface (R8 linear is cheap);
     * the IGN jitter + blur still hide any residual structure. */
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }
  const shadowHeightTexture = buildShadowHeightTexture();

  const terrainUniforms = {
    uShadowData: { value: shadowHeightTexture },
    uShadowRange: { value: new THREE.Vector2(SHADOW_MIN_H, SHADOW_MAX_H) },
    uShadowMap: { value: null },
    uShadowMapSize: { value: new THREE.Vector2(1, 1) },
    uData: { value: terrain.texture },
    uLevel0: { value: terrain.levels[0].texture },
    uLevel1: { value: terrain.levels[1].texture },
    uLevel2: { value: terrain.levels[2].texture },
    uTerritoryTex: { value: territory.texture },
    uDetail: { value: DETAIL[0] },
    uExag: { value: EXAG[0] },
    uTime: { value: 0 },
    uDpr: { value: renderer.getPixelRatio() },
    uFogFar: { value: 330 },
    uCamPos: { value: new THREE.Vector3() },
    uFocusPx: { value: new THREE.Vector2() },
    uViewportPx: { value: new THREE.Vector2(1, 1) },
    uTW: { value: TW },
    uTD: { value: TD },
    uSilk: { value: palette.silk },
    uSilkHigh: { value: palette.silkHigh },
    uSilkDeep: { value: palette.silkDeep },
    uWater: { value: palette.waterCool },
    uShiqingLight: { value: palette.shiqingLight },
    uPlain: { value: palette.plain },
    uHill: { value: palette.hill },
    uMountain: { value: palette.mountain },
    uDeep: { value: palette.shilv },
    uSummit: { value: palette.summit },
    uShiqing: { value: palette.shiqing },
    uGold: { value: palette.gold },
    uVermilion: { value: palette.vermilion },
    uHuaqing: { value: palette.huaqing },
    uZheshi: { value: palette.zheshi },
    uSunTint: { value: palette.ridge },
    uRimColor: { value: new THREE.Vector3(159 / 255, 194 / 255, 207 / 255) },
    uSunDir: { value: new THREE.Vector3(-0.557, 0.616, -0.557).normalize() },
    uRimDir: { value: new THREE.Vector3(0.492, 0.174, 0.853).normalize() },
    /* 投影与金边；createAtmosphere() 会按 profile 立即覆写这些值。 */
    uShadowTint: { value: shadowTint },
    uShadowStrength: { value: 0.22 },
    uShadowSoft: { value: 1.1 },
    uShadowFloor: { value: 0.55 },
    uRimWarm: { value: palette.goldLight },
    uRimStrength: { value: 0 },
    /* 氛围层；createAtmosphere() applies the morning profile immediately. */
    uLightTint: { value: new THREE.Vector3(1, 1, 1) },
    uSmokeTint: { value: new THREE.Vector3(0.42, 0.40, 0.36) },
    uExposure: { value: 1 },
    uContrast: { value: 1 },
    uHaze: { value: 0.30 },
    uValleyMist: { value: 0 },
    uMidHaze: { value: 0 },
    uSmoke: { value: 0 },
    /* 夜观舆图：uNight 由 profile 连续插值；线/金/水用夜版 token。 */
    uNight: { value: 0 },
    uNightLine: { value: srgb(TOKENS.nightZheshi) },
    uNightRidge: { value: srgb('#a9c1d8') },
    uNightGold: { value: srgb(TOKENS.nightGold) },
    uNightWater: { value: srgb(TOKENS.nightWaterInk) },
  };

  const geometry = new THREE.PlaneGeometry(TW, TD, 384, 276);
  geometry.rotateX(-Math.PI / 2);
  geometry.deleteAttribute('normal');

  const terrainMaterial = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: terrainUniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });
  const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
  terrainMesh.renderOrder = 1;
  scene.add(terrainMesh);

  /* ---------------- shadow pass (quarter-res terrain self-shadow) ----------
   * Same mesh, same world positions, 16-step heightfield march at ¼ the
   * drawing-buffer resolution, then a 3×3 blur; the main terrain shader samples
   * the mask. This keeps the real ray march while cutting marched fragments
   * to 1/16 of the screen. */
  const shadowTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  shadowTarget.texture.generateMipmaps = false;
  const shadowBlurTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  shadowBlurTarget.texture.generateMipmaps = false;

  const shadowBlurUniforms = {
    uShadowMap: { value: shadowTarget.texture },
    uShadowTexel: { value: new THREE.Vector2(1, 1) },
  };
  const shadowBlurMaterial = new THREE.ShaderMaterial({
    vertexShader: POST_VERT,
    fragmentShader: SHADOW_BLUR_FRAG,
    uniforms: shadowBlurUniforms,
    depthTest: false,
    depthWrite: false,
  });
  const shadowBlurScene = new THREE.Scene();
  const shadowBlurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  shadowBlurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shadowBlurMaterial));
  const shadowUniforms = {
    uData: terrainUniforms.uData,
    uShadowData: terrainUniforms.uShadowData,
    uShadowRange: terrainUniforms.uShadowRange,
    uTW: terrainUniforms.uTW,
    uTD: terrainUniforms.uTD,
    uExag: terrainUniforms.uExag,
    uDetail: terrainUniforms.uDetail,
    uSunDir: terrainUniforms.uSunDir,
    uShadowStrength: terrainUniforms.uShadowStrength,
    uShadowSoft: terrainUniforms.uShadowSoft,
  };
  const shadowMaterial = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: SHADOW_FRAG,
    uniforms: shadowUniforms,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  });
  /* The main terrain shader samples the *blurred* mask. */
  terrainUniforms.uShadowMap.value = shadowBlurTarget.texture;

  function updateShadowSize() {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const sw = Math.max(1, Math.floor(size.x * 0.25));
    const sh = Math.max(1, Math.floor(size.y * 0.25));
    shadowTarget.setSize(sw, sh);
    shadowBlurTarget.setSize(sw, sh);
    shadowBlurUniforms.uShadowTexel.value.set(1 / sw, 1 / sh);
    terrainUniforms.uShadowMapSize.value.set(size.x, size.y);
  }

  /* The mask is screen-aligned and only depends on the camera, relief, sun and
   * strength. During a hold (QA fps, a paused map) it is frame-identical, so
   * cache the key and skip the 16-step march. Camera flights and sun changes
   * still refresh it every frame; the shadow look is unchanged. */
  let lastShadowKey = '';
  let shadowRenderCount = 0;
  function shadowKey() {
    const u = terrainUniforms;
    return [
      camera.position.x.toFixed(3),
      camera.position.y.toFixed(3),
      camera.position.z.toFixed(3),
      camera.quaternion.x.toFixed(4),
      camera.quaternion.y.toFixed(4),
      camera.quaternion.z.toFixed(4),
      camera.quaternion.w.toFixed(4),
      camera.fov.toFixed(2),
      camera.aspect.toFixed(4),
      u.uExag.value.toFixed(4),
      u.uSunDir.value.x.toFixed(4),
      u.uSunDir.value.y.toFixed(4),
      u.uSunDir.value.z.toFixed(4),
      u.uShadowStrength.value.toFixed(3),
      u.uShadowSoft.value.toFixed(3),
      shadowTarget.width,
      shadowTarget.height,
    ].join('|');
  }

  function renderShadowPass() {
    if (terrainUniforms.uShadowStrength.value <= 0.001) {
      lastShadowKey = '';
      return;
    }
    const key = shadowKey();
    if (key === lastShadowKey) return;
    lastShadowKey = key;
    shadowRenderCount += 1;
    const silkVisible = silkGround.visible;
    const prevBackground = scene.background;
    silkGround.visible = false;
    /* Black clear so pixels outside the terrain read as unshadowed, not as
     * the paper background (which would darken the deckle edge). */
    scene.background = null;
    renderer.setClearColor(0x000000, 1);
    terrainMesh.material = shadowMaterial;
    renderer.setRenderTarget(shadowTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(shadowBlurTarget);
    renderer.render(shadowBlurScene, shadowBlurCamera);
    renderer.setRenderTarget(null);
    terrainMesh.material = terrainMaterial;
    scene.background = prevBackground;
    renderer.setClearColor(0xf3efe6, 1);
    silkGround.visible = silkVisible;
  }

  /* ---------------- post overlay ---------------- */
  const postUniforms = {
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uGrain: { value: 0.022 },
    uVignette: { value: 0.20 },
    uShaft: { value: 0 },
    uShaftDir: { value: new THREE.Vector2(1, 0.14).normalize() },
    uShaftTint: { value: new THREE.Vector3(0.965, 0.89, 0.74) },
    uCloud: { value: 0 },
    uCloudTint: { value: new THREE.Vector3(58 / 255, 68 / 255, 75 / 255) },
    /* The mounting mist / grain follows the hour so night has no bright edge. */
    uOverlayInk: { value: new THREE.Vector3(43 / 255, 36 / 255, 23 / 255) },
    uOverlaySilk: { value: new THREE.Vector3(243 / 255, 239 / 255, 230 / 255) },
    uOverlaySilkHigh: { value: new THREE.Vector3(251 / 255, 248 / 255, 241 / 255) },
  };
  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMaterial = new THREE.ShaderMaterial({
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    uniforms: postUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial));

  /* ---------------- atmosphere (light follows the drama) ---------------- */
  /* Default `morning` is the shipped look; a caller advances the hour via
   * stage.setLightProfile(). It writes the terrain / silk / post uniforms
   * above; it does not own any render pass. */
  const atmosphere = createAtmosphere({
    terrain: terrainUniforms,
    silk: silkUniforms,
    post: postUniforms,
    initial: 'morning',
  });

  /* ---------------- narrative ink overlay ---------------- */
  const inkCanvas = document.getElementById('ink');
  let ink = null;
  if (inkCanvas) {
    ink = createInkOverlay(inkCanvas, {
      camera,
      sampleHeight: terrain.sampleHeight,
      getExag: () => exag * openingHeight,
      getShot: () => shot,
      getDetail: () => detail,
    });
  }

  /* ---------------- opening: scroll unfurl ---------------- */

  /*
   * A deterministic jagged line so the reveal edge reads as torn paper rather
   * than a CSS wipe: one 1px gold stroke and one 1px ink stroke offset by 1px.
   */
  function rodJitter(i) {
    const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1; /* -1 … 1 */
  }

  function buildOpeningRod() {
    if (openingRod) return openingRod;

    const rod = document.createElement('div');
    rod.id = 'scroll-rod';
    rod.setAttribute('aria-hidden', 'true');
    rod.hidden = true;

    /* Parchment shadow cast by the roll onto the still-covered silk (right). */
    const shade = document.createElement('span');
    shade.className = 'scroll-rod-shade';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'scroll-rod-torn');
    svg.setAttribute('viewBox', '0 0 10 1000');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');

    let goldD = 'M4 0';
    let inkD = 'M5 0';
    for (let i = 1; i * 11 <= 1000; i += 1) {
      const y = i * 11;
      const jx = rodJitter(i) * 1.15;
      goldD += ` L${(4 + jx).toFixed(2)} ${y}`;
      inkD += ` L${(5 + jx).toFixed(2)} ${y}`;
    }
    for (const [d, cls] of [
      [goldD, 'rod-gold'],
      [inkD, 'rod-ink'],
    ]) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', cls);
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(path);
    }

    rod.append(shade, svg);
    document.body.appendChild(rod);
    openingRod = rod;
    return rod;
  }

  function setRevealClip(reveal) {
    const clip = reveal >= 1 ? '' : `inset(0 ${((1 - reveal) * 100).toFixed(3)}% 0 0)`;
    if (clip === lastClip) return;
    lastClip = clip;
    canvas.style.clipPath = clip;
    if (inkCanvas) inkCanvas.style.clipPath = clip;
  }

  function setInkOpacity(value) {
    if (!inkCanvas) return;
    const opacity = value >= 1 ? '' : String(value);
    if (opacity === lastInkOpacity) return;
    lastInkOpacity = opacity;
    inkCanvas.style.opacity = opacity;
  }

  function positionRod(reveal, beats) {
    const rod = buildOpeningRod();
    const visible = beats >= OPENING_BEAT_REVEAL_START && openingT < 1;
    if (!visible) {
      if (rodVisible) {
        rodVisible = false;
        rod.classList.remove('is-visible');
        rod.hidden = true;
      }
      return;
    }
    if (!rodVisible) {
      rodVisible = true;
      rod.hidden = false;
      void rod.offsetWidth; /* flush opacity:0 before fading in */
      rod.classList.add('is-visible');
    }
    const leave = smooth01(
      (beats - OPENING_BEAT_ROD_LEAVE) / (OPENING_BEATS - OPENING_BEAT_ROD_LEAVE)
    );
    const w = canvas.clientWidth || window.innerWidth;
    const x = (reveal + leave * OPENING_ROD_EXIT) * w;
    if (lastRodX === null || Math.abs(x - lastRodX) > 0.05) {
      lastRodX = x;
      rod.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
    }
  }

  /**
   * Drive the opening from a 0..1 prelude position (docs/DIRECTOR.md §5).
   *
   * Idempotent and safe every frame. At t = 1 the terrain is back to the normal
   * exaggeration, the clip / ink opacity are cleared and the rod is hidden, so
   * the opening leaves no residue in uniforms or DOM.
   */
  function setOpeningProgress(t01) {
    const raw = clamp(Number.isFinite(Number(t01)) ? Number(t01) : 1, 0, 1);
    const beats = raw * OPENING_BEATS;

    /* Reduced motion (or completion): jump straight to the final state. */
    if (REDUCED_MOTION || raw >= 1) {
      openingT = 1;
      openingHeight = 1;
      openingReveal = 1;
      openingInk = 1;
      openingLift = 0;
      setRevealClip(1);
      setInkOpacity(1);
      positionRod(1, OPENING_BEATS);
      return openingT;
    }

    openingT = raw;
    openingReveal = smooth01(
      (beats - OPENING_BEAT_REVEAL_START) /
        (OPENING_BEAT_REVEAL_END - OPENING_BEAT_REVEAL_START)
    );
    openingHeight = smooth01(
      (beats - OPENING_BEAT_RISE_START) / (OPENING_BEAT_RISE_END - OPENING_BEAT_RISE_START)
    );
    openingInk = smooth01(
      (beats - OPENING_BEAT_INK_START) / (OPENING_BEAT_INK_END - OPENING_BEAT_INK_START)
    );
    /* A touch further / higher while the sheet unrolls, settling to 全景 over
     * beats 12–16. */
    openingLift = 1 - smooth01((beats - 12) / 4);

    setRevealClip(openingReveal);
    setInkOpacity(openingInk);
    positionRod(openingReveal, beats);
    return openingT;
  }

  function getOpeningProgress() {
    return openingT;
  }

  /* ---------------- camera rig ---------------- */
  let mobile = false;
  let shot = 0;
  let grazingEnabled = true;
  let exag = EXAG[0];
  let detail = DETAIL[0];
  let arcLift = 0;
  let flight = null;
  let dragging = false;
  let yawVel = 0;
  let lastWheel = 0;
  let lastPointer = { x: 0, y: 0, t: 0 };
  let running = false;
  let narrative = { terr: 0, routes: false, attack: false };

  const cam = {
    x: ANCHOR.x,
    z: ANCHOR.z,
    dist: 120,
    pitch: 58,
    fov: 30,
    yaw: 0,
    zoom: 1,
  };

  function framingFit(aspect) {
    /* Landscape: fill ~92% x ~88% at 16:10. */
    if (aspect >= 1.2) return 0.54;
    return lerp(0.54, 0.72, clamp((1.2 - aspect) / (1.2 - 0.462), 0, 1));
  }

  function presetDistance(index) {
    if (mobile) return PORTRAIT_DIST[index] * TW;
    const a = camera.aspect;
    const ultrawide = a > 1.9 ? 1 + (a - 1.9) * 0.09 : 1;
    return SHOTS[index].distance * TW * ultrawide * framingFit(a);
  }

  function presetPitch(index) {
    if (index >= 3 && !grazingEnabled) {
      return mobile ? BASE_PORTRAIT_CLOSE_PITCH[index] : BASE_CLOSE_PITCH[index];
    }
    return mobile ? PORTRAIT_PITCH[index] : SHOTS[index].pitch;
  }

  function presetFov(index) {
    return SHOTS[index].fov + (mobile ? 4 : 0);
  }

  function targetFocus(shotIndex, focusX, focusZ) {
    if (mobile && shotIndex === 0) return { ...PORTRAIT_OVERVIEW };
    const w = mobile ? PORTRAIT_FOCUS[shotIndex] : FOCUS_WEIGHT[shotIndex];
    return {
      x: lerp(ANCHOR.x, focusX, w),
      z: lerp(ANCHOR.z, focusZ, w),
    };
  }

  function finishFlight() {
    if (!flight) return;
    cam.x = flight.to.x;
    cam.z = flight.to.z;
    cam.dist = flight.to.dist;
    cam.pitch = flight.to.pitch;
    cam.fov = flight.to.fov;
    cam.yaw = flight.to.yaw;
    cam.zoom = flight.to.zoom;
    exag = flight.toExag;
    detail = flight.toDetail;
    arcLift = 0;
    flight = null;
    onTransitionEnd();
  }

  function cancelFlight() {
    if (!flight) return;
    flight = null;
    arcLift = 0;
    onTransitionEnd();
  }

  function flyTo(shotIndex, focusX, focusZ, opts = {}) {
    const focus = targetFocus(shotIndex, focusX, focusZ);
    const preset = SHOTS[shotIndex];
    const to = {
      x: focus.x,
      z: focus.z,
      dist: presetDistance(shotIndex),
      pitch: presetPitch(shotIndex),
      fov: presetFov(shotIndex),
      yaw: 0,
      zoom: 1,
    };
    const duration = REDUCED_MOTION ? 200 : opts.duration ?? preset.duration;
    flight = {
      from: { ...cam },
      to,
      fromExag: exag,
      toExag: EXAG[shotIndex],
      fromDetail: detail,
      toDetail: DETAIL[shotIndex],
      start: performance.now(),
      duration: Math.max(1, duration),
      arc: preset.arc,
    };
    shot = shotIndex;
    lastWheel = 0;
    yawVel = 0;
    onTransitionStart(duration);
    if (opts.immediate) flight.start = performance.now() - duration;
  }

  /*
   * 掠地镜头开关（上层的可关闭口）。只在近景/特写生效；切换时走原有的
   * 镜头过渡系统做一次短推拉，不瞬移。全景/远景/中景永远不受影响。
   */
  function setGrazingEnabled(on) {
    const next = Boolean(on);
    if (next === grazingEnabled) return grazingEnabled;
    grazingEnabled = next;
    if (shot >= 3) {
      const pitch = presetPitch(shot);
      if (flight) {
        flight.to.pitch = pitch;
      } else {
        const duration = REDUCED_MOTION ? 200 : 700;
        flight = {
          from: { ...cam },
          to: { ...cam, pitch },
          fromExag: exag,
          toExag: exag,
          fromDetail: detail,
          toDetail: detail,
          start: performance.now(),
          duration,
          arc: 0,
        };
        onTransitionStart(duration);
      }
    }
    return grazingEnabled;
  }

  /*
   * Camera follow: while the film shows somebody marching, the camera target is
   * gently biased toward them. Flights always win; the bias eases in/out so the
   * shot presets stay intact.
   */
  const follow = { x: 0, z: 0, w: 0, tx: 0, tz: 0, tw: 0 };

  function setFollowTarget(x, z, weight) {
    const w = clamp(weight || 0, 0, 1);
    follow.tw = w;
    if (w > 0 && Number.isFinite(x) && Number.isFinite(z)) {
      follow.tx = x;
      follow.tz = z;
    }
  }

  function update(now, dt) {
    if (flight) {
      const t = clamp((now - flight.start) / flight.duration, 0, 1);
      const e = easeCamera(t);
      cam.x = lerp(flight.from.x, flight.to.x, e);
      cam.z = lerp(flight.from.z, flight.to.z, e);
      cam.dist = lerp(flight.from.dist, flight.to.dist, e);
      cam.pitch = lerp(flight.from.pitch, flight.to.pitch, e);
      cam.fov = lerp(flight.from.fov, flight.to.fov, e);
      cam.yaw = lerp(flight.from.yaw, flight.to.yaw, e);
      cam.zoom = lerp(flight.from.zoom, flight.to.zoom, e);
      exag = lerp(flight.fromExag, flight.toExag, e);
      detail = lerp(flight.fromDetail, flight.toDetail, e);
      arcLift = 4.0 * e * (1.0 - e) * flight.arc * flight.to.dist;
      if (t >= 1) finishFlight();
    } else {
      arcLift = 0;
      if (!dragging) {
        if (Math.abs(yawVel) > 1e-4) {
          cam.yaw = clamp(cam.yaw + yawVel * dt, -YAW_LIMIT, YAW_LIMIT);
          if (Math.abs(cam.yaw) >= YAW_LIMIT - 1e-6) yawVel = 0;
          yawVel *= Math.pow(0.92, dt * 60);
        } else {
          yawVel = 0;
        }
        if (lastWheel && now - lastWheel > 140) {
          const k = 1 - Math.exp(-dt / 0.16);
          cam.zoom += (1 - cam.zoom) * k;
          if (Math.abs(cam.zoom - 1) < 0.0005) cam.zoom = 1;
        }
      }
    }

    /* The opening scales relief on top of the shot exaggeration. At t = 1 the
     * factor is exactly 1, so the ordinary height pipeline is untouched. */
    const effectiveExag = exag * openingHeight;
    const pitch = clamp(cam.pitch + 4 * openingLift, PITCH_MIN, PITCH_MAX);

    /* Follow bias: ease toward the marching actor; a flight cancels it.
     * Deliberately slow (0.85/s) and speed-capped so the frame never swings. */
    const fk = 1 - Math.exp(-dt * 0.85);
    const targetW = flight ? 0 : follow.tw;
    follow.w += (targetW - follow.w) * Math.min(1, fk * 1.6);
    if (follow.w > 0.002) {
      const dx = follow.tx - follow.x;
      const dz = follow.tz - follow.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-4) {
        const maxStep = 2.0 * dt; /* world units per second */
        const step = Math.min(dist, maxStep);
        follow.x += (dx / dist) * step;
        follow.z += (dz / dist) * step;
      }
    }
    const lookX = lerp(cam.x, follow.x, follow.w);
    const lookZ = lerp(cam.z, follow.z, follow.w);

    const ty = terrain.sampleHeight(lookX, lookZ) * effectiveExag + 0.68;
    const az = YAW_ANCHOR + cam.yaw;
    const d = cam.dist * clamp(cam.zoom, ZOOM_MIN, ZOOM_MAX) * (1 + 0.14 * openingLift);
    const horiz = Math.cos(pitch * DEG) * d;
    const vert = Math.sin(pitch * DEG) * d;
    camera.position.set(
      lookX + Math.sin(az) * horiz,
      ty + vert + arcLift,
      lookZ + Math.cos(az) * horiz
    );
    camera.lookAt(lookX, ty, lookZ);
    if (camera.fov !== cam.fov) {
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
    }

    terrainUniforms.uExag.value = effectiveExag;
    terrainUniforms.uDetail.value = detail;
    terrainUniforms.uCamPos.value.copy(camera.position);
    terrainUniforms.uTime.value = now * 0.001;
    terrainUniforms.uDpr.value = renderer.getPixelRatio();
    /* The camera looks at the chapter focus, so the focus projects to the
     * viewport centre. Feeding it in CSS pixels lets both shaders place the
     * 导演光 without a per-frame projection round-trip. */
    const vw = canvas.clientWidth || window.innerWidth;
    const vh = canvas.clientHeight || window.innerHeight;
    terrainUniforms.uFocusPx.value.set(vw * 0.5, vh * 0.5);
    terrainUniforms.uViewportPx.value.set(vw, vh);
    silkUniforms.uCamPos.value.copy(camera.position);
    silkUniforms.uDpr.value = renderer.getPixelRatio();
    silkUniforms.uFocusPx.value.copy(terrainUniforms.uFocusPx.value);
    silkUniforms.uViewportPx.value.copy(terrainUniforms.uViewportPx.value);
    postUniforms.uTime.value = now * 0.001;
    atmosphere.update(now);
  }

  function render() {
    renderShadowPass();
    renderer.render(scene, camera);
    renderer.autoClear = false;
    renderer.render(postScene, postCamera);
    renderer.autoClear = true;
    if (ink) ink.draw();
  }

  function resize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    renderer.setSize(w, h, false);
    updateShadowSize();
    const wasMobile = mobile;
    mobile = w < 600;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    postUniforms.uAspect.value = w / h;
    if (ink) ink.resize(w, h, renderer.getPixelRatio());
    if (!flight) {
      cam.dist = presetDistance(shot);
      cam.fov = presetFov(shot);
      if (wasMobile !== mobile) cam.pitch = presetPitch(shot);
    }
    update(performance.now(), 0);
    render();
  }

  /* ---------------- input ---------------- */
  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    cancelFlight();
    dragging = true;
    yawVel = 0;
    lastPointer = { x: event.clientX, y: event.clientY, t: performance.now() };
    canvas.setPointerCapture?.(event.pointerId);
  }

  function onPointerMove(event) {
    if (!dragging) return;
    const now = performance.now();
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    const dt = Math.max(8, now - lastPointer.t) / 1000;
    cam.yaw = clamp(cam.yaw - dx * 0.0024, -YAW_LIMIT, YAW_LIMIT);
    cam.pitch = clamp(cam.pitch + dy * 0.07, PITCH_MIN, PITCH_MAX);
    const v = (-dx * 0.0024) / dt;
    yawVel = clamp(v, -(12 * DEG), 12 * DEG);
    lastPointer = { x: event.clientX, y: event.clientY, t: now };
  }

  function onPointerUp(event) {
    dragging = false;
    try {
      canvas.releasePointerCapture?.(event.pointerId);
    } catch (e) {
      /* ignore */
    }
  }

  function onWheel(event) {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0015);
    cam.zoom = clamp(cam.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    lastWheel = performance.now();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  /* ---------------- sampling (P0 verification) ---------------- */
  function sampleAt(lon, lat) {
    const x = ((lon - GEO.lon0) / (GEO.lon1 - GEO.lon0)) * TW - TW * 0.5;
    const z = ((GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0)) * TD - TD * 0.5;
    const y = terrain.sampleHeight(x, z) * exag * openingHeight;
    update(performance.now(), 0);
    render();

    const proj = new THREE.Vector3(x, y, z).project(camera);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const sx = (proj.x * 0.5 + 0.5) * w;
    const sy = (-proj.y * 0.5 + 0.5) * h;
    const onScreen = proj.z > -1 && proj.z < 1 && sx >= 0 && sx < w && sy >= 0 && sy < h;
    if (!onScreen) {
      return { lon, lat, world: [Number(x.toFixed(2)), Number(z.toFixed(2))], onScreen: false, screen: [sx, sy] };
    }

    const dpr = renderer.getPixelRatio();
    const gl = renderer.getContext();
    const glX = clamp(Math.round(sx * dpr) - 1, 0, canvas.width - 3);
    const glY = clamp(canvas.height - Math.round(sy * dpr) - 2, 0, canvas.height - 3);
    const buf = new Uint8Array(4 * 9);
    gl.readPixels(glX, glY, 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const inkPx = ink ? ink.sample3(sx, sy) : Array.from({ length: 9 }, () => [0, 0, 0, 0]);

    const composites = [];
    for (let i = 0; i < 9; i++) {
      const bg = [buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2]];
      const fg = inkPx[i];
      const a = fg[3];
      composites.push([
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
      ]);
    }
    const center = composites[4];
    const med = [0, 1, 2].map((c) => median(composites.map((p) => p[c])));
    return {
      lon,
      lat,
      world: [Number(x.toFixed(2)), Number(z.toFixed(2))],
      onScreen: true,
      screen: [Number(sx.toFixed(1)), Number(sy.toFixed(1))],
      color: hex(center),
      median: hex(med),
      webgl: hex([buf[16], buf[17], buf[18]]),
      ink: hex([inkPx[4][0], inkPx[4][1], inkPx[4][2]]),
    };
  }

  function getFraming() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const x of [-TW * 0.5, TW * 0.5]) {
      for (const z of [-TD * 0.5, TD * 0.5]) {
        const y = terrain.sampleHeight(x, z) * exag * openingHeight;
        const p = new THREE.Vector3(x, y, z).project(camera);
        const sx = (p.x * 0.5 + 0.5) * w;
        const sy = (-p.y * 0.5 + 0.5) * h;
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
      }
    }
    return {
      widthPct: Number((((maxX - minX) / w) * 100).toFixed(1)),
      heightPct: Number((((maxY - minY) / h) * 100).toFixed(1)),
      bbox: [Number(minX.toFixed(0)), Number(minY.toFixed(0)), Number(maxX.toFixed(0)), Number(maxY.toFixed(0))],
    };
  }

  function setNarrative(chapter) {
    narrative = {
      terr: chapter && chapter.terr != null ? chapter.terr : 0,
      routes: !!(chapter && chapter.routes),
      attack: !!(chapter && chapter.attack),
      /* 萨尔浒 (chapter 4) drives the four advances per battle step. */
      battle: !!(chapter && chapter.steps),
    };
    territory.update(narrative.terr);
    if (ink) {
      ink.setChapter(narrative);
      /* A chapter change / resync starts from the pre-battle state; the
       * director's seek path re-applies the correct step immediately after. */
      ink.resetBattle();
    }
  }

  function setBattleStep(index, opts = {}) {
    if (ink) ink.setBattleStep(index, opts);
  }

  function setBattleProgress(index, t01, opts = {}) {
    if (ink) ink.setBattleProgress(index, t01, opts);
  }

  function clearBattle() {
    if (ink) ink.resetBattle();
  }

  function getBattleState() {
    return ink ? ink.getBattleState() : null;
  }

  /* ---------------- boot ---------------- */
  function start(initialFocus) {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    updateShadowSize();
    mobile = w < 600;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    postUniforms.uAspect.value = w / h;
    if (ink) ink.resize(w, h, renderer.getPixelRatio());

    const startFocus = targetFocus(0, initialFocus ? initialFocus.x : ANCHOR.x, initialFocus ? initialFocus.z : ANCHOR.z);
    cam.x = startFocus.x;
    cam.z = startFocus.z;
    cam.dist = presetDistance(0);
    cam.fov = presetFov(0);
    cam.pitch = presetPitch(0);
    update(performance.now(), 0);
    render();

    /* A quiet opening: settle in from slightly further and higher. */
    const intro = { ...cam };
    cam.dist = intro.dist * 1.24;
    cam.pitch = presetPitch(0) + 5;
    cam.fov = presetFov(0) + 3;
    cam.yaw = 0;
    cam.zoom = 1;
    exag = EXAG[0];
    detail = DETAIL[0];
    flight = {
      from: { ...cam },
      to: { ...intro },
      fromExag: EXAG[0],
      toExag: EXAG[0],
      fromDetail: DETAIL[0],
      toDetail: DETAIL[0],
      start: performance.now(),
      duration: REDUCED_MOTION ? 200 : SHOTS[0].duration,
      arc: SHOTS[0].arc * 1.4,
    };
    shot = 0;
    onTransitionStart(SHOTS[0].duration);

    let last = performance.now();
    running = true;
    const loop = (now) => {
      if (!running) return;
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      update(now, dt);
      if (onFrame) onFrame(now, dt);
      render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    window.__atlas = {
      ready: true,
      getState: () => ({
        shot,
        mobile,
        exag,
        effectiveExag: exag * openingHeight,
        detail,
        opening: openingT,
        openingHeight,
        openingReveal,
        openingInk,
        openingLift,
        cam: { ...cam },
        pitch: Number(cam.pitch.toFixed(2)),
        grazing: grazingEnabled,
        light: atmosphere.getState(),
        narrative: { ...narrative },
        transitioning: !!flight,
        aspect: camera.aspect,
      }),
      sample: sampleAt,
      getFraming,
      getBattleState,
      setLightProfile: (name, opts) => atmosphere.setProfile(name, opts),
      getLightState: () => atmosphere.getState(),
      getLightProfiles: () => atmosphere.listProfiles(),
      /* Dev calibration hooks: a manual sun / shadow override on top of the
       * selected profile. Not used by the narrative director. */
      setSunDirectionOverride: (azimuthDeg, elevationDeg) =>
        atmosphere.setSunOverride(azimuthDeg, elevationDeg),
      setShadowStrength: (value) => atmosphere.setShadowOverride({ strength: value }),
      setShadowSoftness: (value) => atmosphere.setShadowOverride({ soft: value }),
      clearLightOverride: () => atmosphere.clearOverrides(),
      setGrazingEnabled,
      getGrazingEnabled: () => grazingEnabled,
      getShadowRenderCount: () => shadowRenderCount,
    };
  }

  return {
    renderer,
    scene,
    camera,
    start,
    resize,
    flyTo,
    setNarrative,
    setBattleStep,
    setBattleProgress,
    clearBattle,
    getBattleState,
    sampleAt,
    getShot: () => shot,
    getExaggeration: () => exag * openingHeight,
    getDetail: () => detail,
    setLightProfile: (name, opts) => atmosphere.setProfile(name, opts),
    getLightProfile: () => atmosphere.getName(),
    getLightState: () => atmosphere.getState(),
    getLightProfiles: () => atmosphere.listProfiles(),
    setSunDirectionOverride: (azimuthDeg, elevationDeg) =>
      atmosphere.setSunOverride(azimuthDeg, elevationDeg),
    setShadowStrength: (value) => atmosphere.setShadowOverride({ strength: value }),
    setShadowSoftness: (value) => atmosphere.setShadowOverride({ soft: value }),
    clearLightOverride: () => atmosphere.clearOverrides(),
    setGrazingEnabled,
    getGrazingEnabled: () => grazingEnabled,
    setFollowTarget,
    isTransitioning: () => !!flight,
    setOpeningProgress,
    getOpeningProgress,
    stop: () => {
      running = false;
    },
  };
}
