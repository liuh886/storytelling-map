/*
 * 光随戏走 · Atmosphere controller.
 *
 * A tiny, uniform-driven grading layer over the existing 绢本青绿 stage. It
 * owns the hour-of-day values from docs/design/ATMOSPHERE.md §2 and writes
 * them into the *existing* terrain / silk / post uniforms:
 *
 *   terrain  uSunDir · uRimDir · uSunTint · uRimColor · uLightTint ·
 *            uExposure · uContrast · uHaze · uValleyMist · uMidHaze · uSmoke ·
 *            uShadowStrength · uShadowSoft · uRimStrength
 *   silk     uExposure · uContrast · uLightTint
 *   post     uVignette · uShaft · uShaftDir · uCloud
 *
 * Profiles never snap: setProfile() starts an eased interpolation over N
 * beats (1 beat = 1000 ms @ 60 BPM; default 3.5 beats) from whatever values
 * are on screen right now, so a chapter boundary is a slow swell of light.
 *
 * `morning` reproduces the shipped look exactly (identity grade, the original
 * sun / rim vectors, 0.30 far-haze mix, 0.20 vignette), so it is the default
 * and the app is unchanged until a caller asks for another hour.
 *
 * The scene must still read as silk: every tint is a multiplier around white
 * (kelvinTint) and the two extra fog layers use the paper/mineral tokens, not
 * a grey filter.
 */

import * as THREE from 'three';
import { TOKENS, srgb, kelvinTint } from './palette.js';

export const BEAT_MS = 1000; /* the director runs at 60 BPM */
export const DEFAULT_TRANSITION_BEATS = 3.5;

/* The chapter → profile mapping documented in ATMOSPHERE.md §2. */
export const CHAPTER_LIGHT = Object.freeze([
  'dawn', /* 一 十三副甲 · 清晨 */
  'morning', /* 二 统一女真 · 上午 */
  'morning', /* 三 建后金 · 正午偏西 */
  'dusk', /* 四 七大恨 · 黄昏 */
  'storm', /* 五 萨尔浒 · 阴云 */
  'night', /* 六 尾声 · 夜 */
]);

/*
 * Profile table. Colours are display-referred sRGB multipliers / additive
 * rim colours, exactly the space the stage shaders work in.
 *
 *   kelvin        the light temperature from the spec table
 *   fog           the spec's fog density (0.12 … 0.45); mapped to the shader's
 *                 far-haze mix below so 0.18 == the original 0.30 mix
 *   sunDir/rimDir world-space direction *toward* the key / rim
 *   exposure      linear gain after the focus spotlight
 *   contrast      gain around the paper mid-grey (1.0 = shipped look)
 *   ambient       strength of the kelvin tint applied to the whole painting
 *   valleyMist    low-elevation ink-wash mist (world space, drifting)
 *   midHaze       mid-distance ink-wash band (world space, drifting)
 *   smoke         storm smoke tint mixed into both fog layers
 *   shaft/cloud   screen-space dawn shaft / storm top cloud band (alpha)
 *   shadowStrength  terrain self-shadow strength (dawn/dusk strong, storm soft)
 *   shadowSoft      penumbra width in march steps (storm/night wider)
 *   rimStrength     0…1 gate for the dawn/dusk golden ridge rim
 */
export const LIGHT_PROFILES = Object.freeze({
  dawn: Object.freeze({
    key: 'dawn',
    label: '清晨',
    chapters: '第一章 · 十三副甲',
    kelvin: 4200,
    fog: 0.25,
    contrastLabel: '中',
    sunTint: '#ffe6c2',
    rimColor: '#d9c7a8',
    sunDir: [0.90, 0.34, -0.18],
    rimDir: [-0.46, 0.20, 0.86],
    exposure: 0.94,
    contrast: 1.28,
    ambient: 0.18,
    valleyMist: 0.60,
    midHaze: 0.40,
    smoke: 0,
    vignette: 0.21,
    shaft: 0.075,
    shaftDir: [1, 0.14],
    cloud: 0,
    shadowStrength: 1.15,
    shadowSoft: 0.95,
    rimStrength: 1,
  }),
  morning: Object.freeze({
    key: 'morning',
    label: '上午',
    chapters: '第二 / 三章 · 统一女真 · 建后金',
    kelvin: 5600,
    fog: 0.18,
    contrastLabel: '中高',
    /* The shipped look, verbatim: these are the values scene.js has always
     * used. (The spec's 中高 contrast is relative to dawn; the identity grade
     * keeps the default frame untouched.) */
    sunTint: '#f4eddd',
    rimColor: '#9fc2cf',
    sunDir: [-0.557, 0.616, -0.557],
    rimDir: [0.492, 0.174, 0.853],
    exposure: 1,
    contrast: 1,
    ambient: 0,
    valleyMist: 0,
    midHaze: 0,
    smoke: 0,
    vignette: 0.2,
    shaft: 0,
    shaftDir: [1, 0.14],
    cloud: 0,
    shadowStrength: 0.25,
    shadowSoft: 1.1,
    rimStrength: 0,
  }),
  dusk: Object.freeze({
    key: 'dusk',
    label: '黄昏',
    chapters: '第四章 · 七大恨',
    kelvin: 3600,
    fog: 0.22,
    contrastLabel: '高',
    sunTint: '#ffcf94',
    rimColor: '#d3a271',
    sunDir: [-0.93, 0.17, 0.25],
    rimDir: [0.52, 0.16, 0.84],
    exposure: 0.88,
    contrast: 1.55,
    ambient: 0.30,
    valleyMist: 0.32,
    midHaze: 0.38,
    smoke: 0,
    vignette: 0.22,
    shaft: 0,
    shaftDir: [1, 0.14],
    cloud: 0,
    shadowStrength: 1.30,
    shadowSoft: 0.85,
    rimStrength: 1,
  }),
  storm: Object.freeze({
    key: 'storm',
    label: '阴云',
    chapters: '第五章 · 萨尔浒',
    kelvin: 6500,
    fog: 0.45,
    contrastLabel: '高',
    sunTint: '#dbe7ff',
    rimColor: '#9aabb6',
    sunDir: [0.06, 0.98, 0.10],
    rimDir: [0.55, 0.24, 0.80],
    exposure: 0.72,
    contrast: 1.50,
    ambient: 0.42,
    valleyMist: 0.82,
    midHaze: 0.70,
    smoke: 0.72,
    /* Overcast paper: cooler and one step darker than the day silk. */
    paper: '#dfe2db',
    paperDeep: '#d3d6cf',
    paperHigh: '#eceee7',
    vignette: 0.23,
    shaft: 0,
    shaftDir: [1, 0.14],
    cloud: 0.36,
    shadowStrength: 0.50,
    shadowSoft: 2.2,
    shadowFloor: 0.48,
    rimStrength: 0,
  }),
  night: Object.freeze({
    key: 'night',
    label: '夜',
    chapters: '第六章 · 尾声',
    kelvin: 7000,
    fog: 0.30,
    contrastLabel: '高',
    sunTint: '#cfe0ff',
    rimColor: '#8fa6b8',
    sunDir: [-0.58, 0.30, -0.76],
    rimDir: [0.62, 0.22, 0.75],
    exposure: 1.0,
    contrast: 1.06,
    ambient: 0.42,
    valleyMist: 0.52,
    midHaze: 0.36,
    smoke: 0,
    vignette: 0.24,
    shaft: 0,
    shaftDir: [1, 0.14],
    cloud: 0,
    shadowStrength: 0.55,
    shadowSoft: 2.6,
    shadowFloor: 0.40,
    rimStrength: 0,
    night: 1,
  }),
});

export const LIGHT_PROFILE_NAMES = Object.freeze(Object.keys(LIGHT_PROFILES));

/* Dawn's screen-space shaft and the storm's top cloud band share these
 * display-referred tints. */
const SHAFT_TINT = '#f6e3bd';
const CLOUD_TINT = '#3a444b';
const SMOKE_TINT = '#6b675c';

const SCALAR_KEYS = [
  'kelvin',
  'fog',
  'exposure',
  'contrast',
  'haze',
  'valleyMist',
  'midHaze',
  'smoke',
  'vignette',
  'shaft',
  'cloud',
  'shadowStrength',
  'shadowSoft',
  'shadowFloor',
  'rimStrength',
  'night',
];
const VECTOR_KEYS = [
  'sunDir',
  'rimDir',
  'sunTint',
  'rimColor',
  'lightTint',
  'shaftDir',
  'silk',
  'silkDeep',
  'silkHigh',
];

/* Moonlight rim/ridge colour for the night profile. */
const NIGHT_MOON = '#8fa6b8';

/* The spec fog value → the shader's far-haze mix. 0.18 must land on the
 * shipped 0.30 mix so `morning` is pixel-for-pixel the old stage. */
export function fogToHaze(fog) {
  return Math.min(0.85, Math.max(0, ((Number(fog) || 0) / 0.18) * 0.3));
}

function vec3FromHex(hex) {
  return srgb(hex);
}

function resolveProfile(name) {
  const p = LIGHT_PROFILES[name];
  if (!p) throw new Error(`unknown light profile: ${name}`);
  return {
    name,
    label: p.label,
    kelvin: p.kelvin,
    fog: p.fog,
    exposure: p.exposure,
    contrast: p.contrast,
    haze: fogToHaze(p.fog),
    valleyMist: p.valleyMist,
    midHaze: p.midHaze,
    smoke: p.smoke,
    vignette: p.vignette,
    shaft: p.shaft,
    cloud: p.cloud,
    shadowStrength: p.shadowStrength ?? 0,
    shadowSoft: p.shadowSoft ?? 1,
    shadowFloor: p.shadowFloor ?? 0.55,
    rimStrength: p.rimStrength ?? 0,
    night: p.night ?? 0,
    sunDir: new THREE.Vector3().fromArray(p.sunDir).normalize(),
    rimDir: new THREE.Vector3().fromArray(p.rimDir).normalize(),
    sunTint: vec3FromHex(p.sunTint),
    rimColor: vec3FromHex(p.rimColor),
    lightTint: kelvinTint(p.kelvin, p.ambient),
    shaftDir: new THREE.Vector2().fromArray(p.shaftDir).normalize(),
    silk: vec3FromHex(p.paper || TOKENS.silk).lerp(vec3FromHex(TOKENS.nightSilk), p.night ?? 0),
    silkDeep: vec3FromHex(p.paperDeep || TOKENS.silkDeep).lerp(
      vec3FromHex(TOKENS.nightGround),
      p.night ?? 0
    ),
    silkHigh: vec3FromHex(p.paperHigh || TOKENS.silkHigh).lerp(
      vec3FromHex(NIGHT_MOON),
      p.night ?? 0
    ),
  };
}

function cloneState(source) {
  const out = {};
  for (const key of SCALAR_KEYS) out[key] = source[key];
  for (const key of VECTOR_KEYS) out[key] = source[key].clone();
  return out;
}

function smootherstep(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * @param {object} uniforms
 * @param {object} uniforms.terrain  terrain ShaderMaterial uniforms
 * @param {object} uniforms.silk     silk ground ShaderMaterial uniforms
 * @param {object} uniforms.post     post overlay ShaderMaterial uniforms
 * @param {string} [initial='morning']
 */
export function createAtmosphere({ terrain, silk, post, initial = 'morning' }) {
  const shaftTint = vec3FromHex(SHAFT_TINT);
  const cloudTint = vec3FromHex(CLOUD_TINT);
  const smokeTint = vec3FromHex(SMOKE_TINT);
  const baseInk = vec3FromHex(TOKENS.ink);

  /* Cool cast-shadow multiplier: the #3a4a4a hue, normalised to a mid
   * luminance so it shades the mineral colours instead of blackening them. */
  const shadowInk = vec3FromHex(TOKENS.shadowInk);
  const shadowLuma =
    0.2126 * shadowInk.x + 0.7152 * shadowInk.y + 0.0722 * shadowInk.z;
  /* 0.46 is the multiplier luminance the shader comments / SHADOW.md refer to;
   * scene.js uses the same default so the value is identical before the first
   * apply(). */
  const shadowTint = shadowInk.clone().multiplyScalar(0.46 / Math.max(shadowLuma, 1e-4));
  const rimWarm = vec3FromHex(TOKENS.goldLight);

  /* The coordinator wires body[data-light] / .is-night from main.js; keeping
   * it in sync here as well means a bare setLightProfile('night') already
   * flips the HUD, and the dev page / QA need no extra code. */
  function syncNightDom(name) {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.light = name;
    if (!document.body) return;
    document.body.dataset.light = name;
    document.body.classList.toggle('is-night', name === 'night');
  }

  let state = resolveProfile(initial);
  let targetName = initial;
  let appliedName = initial;
  let transition = null;
  /* Dev-only manual override (sun angle / shadow strength) on top of the
   * profile. The director never touches it; dev/shadow.html does. */
  const override = { sunDir: null, shadowStrength: null, shadowSoft: null };

  function apply() {
    const sun = override.sunDir || state.sunDir;
    terrain.uSunDir.value.copy(sun);
    terrain.uRimDir.value.copy(state.rimDir);
    terrain.uSunTint.value.copy(state.sunTint);
    terrain.uRimColor.value.copy(state.rimColor);
    terrain.uLightTint.value.copy(state.lightTint);
    terrain.uExposure.value = state.exposure;
    terrain.uContrast.value = state.contrast;
    terrain.uHaze.value = state.haze;
    terrain.uValleyMist.value = state.valleyMist;
    terrain.uMidHaze.value = state.midHaze;
    terrain.uSmoke.value = state.smoke;
    terrain.uSmokeTint.value.copy(smokeTint);
    terrain.uShadowTint.value.copy(shadowTint);
    terrain.uShadowStrength.value =
      override.shadowStrength != null ? override.shadowStrength : state.shadowStrength;
    terrain.uShadowSoft.value = override.shadowSoft != null ? override.shadowSoft : state.shadowSoft;
    terrain.uShadowFloor.value = state.shadowFloor;
    terrain.uRimWarm.value.copy(rimWarm);
    terrain.uRimStrength.value = state.rimStrength;

    /* 夜档把绢、山脊光与边的参考色一起压进暗纸；白天 profile 是恒等值。 */
    terrain.uSilk.value.copy(state.silk);
    terrain.uSilkHigh.value.copy(state.silkHigh);
    terrain.uSilkDeep.value.copy(state.silkDeep);
    terrain.uNight.value = state.night;

    silk.uSilk.value.copy(state.silk);
    silk.uSilkDeep.value.copy(state.silkDeep);
    silk.uExposure.value = state.exposure;
    silk.uContrast.value = state.contrast;
    silk.uLightTint.value.copy(state.lightTint);

    post.uVignette.value = state.vignette;
    post.uShaft.value = state.shaft;
    post.uShaftDir.value.copy(state.shaftDir);
    post.uShaftTint.value.copy(shaftTint);
    post.uCloud.value = state.cloud;
    post.uCloudTint.value.copy(cloudTint);
    post.uOverlayInk.value.copy(baseInk);
    const overlayScale = 0.65 + 0.35 * state.exposure;
    post.uOverlaySilk.value.copy(state.silk).multiplyScalar(overlayScale).multiply(state.lightTint);
    post.uOverlaySilkHigh.value
      .copy(state.silkHigh)
      .multiplyScalar(overlayScale)
      .multiply(state.lightTint);
  }

  function setProfile(name, opts = {}) {
    const next = resolveProfile(name);
    const beats = Number.isFinite(Number(opts.transitionBeats))
      ? Math.max(0, Number(opts.transitionBeats))
      : DEFAULT_TRANSITION_BEATS;
    const duration = opts.immediate ? 0 : beats * BEAT_MS;
    const from = cloneState(state);
    targetName = name;
    if (duration <= 0) {
      state = next;
      appliedName = name;
      transition = null;
      syncNightDom(name);
      apply();
      return getState();
    }
    transition = {
      from,
      to: next,
      start: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      duration,
      beats,
      progress: 0,
    };
    syncNightDom(name);
    apply();
    return getState();
  }

  function update(now) {
    if (transition) {
      const t = Math.min(1, Math.max(0, (now - transition.start) / transition.duration));
      const e = smootherstep(t);
      const from = transition.from;
      const to = transition.to;
      for (const key of SCALAR_KEYS) state[key] = lerp(from[key], to[key], e);
      for (const key of VECTOR_KEYS) state[key].lerpVectors(from[key], to[key], e);
      transition.progress = t;
      if (t >= 1) {
        state = cloneState(to);
        appliedName = targetName;
        transition = null;
      }
    }
    apply();
    return state;
  }

  /* ---- dev calibration: manual sun / shadow on top of a profile ---- */
  function setSunOverride(azimuthDeg, elevationDeg) {
    const az = (Number(azimuthDeg) || 0) * (Math.PI / 180);
    const el = Math.max(0, Math.min(89, Number(elevationDeg) || 0)) * (Math.PI / 180);
    /* Compass azimuth: 0 = north (−z), 90 = east (+x), 270 = west (−x). */
    override.sunDir = new THREE.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      -Math.cos(az) * Math.cos(el)
    ).normalize();
    apply();
    return getState();
  }

  function setShadowOverride({ strength, soft } = {}) {
    if (Number.isFinite(Number(strength))) {
      override.shadowStrength = Math.max(0, Number(strength));
    }
    if (Number.isFinite(Number(soft))) {
      override.shadowSoft = Math.max(0.1, Number(soft));
    }
    apply();
    return getState();
  }

  function clearOverrides() {
    override.sunDir = null;
    override.shadowStrength = null;
    override.shadowSoft = null;
    apply();
    return getState();
  }

  function getState() {
    return {
      name: targetName,
      applied: appliedName,
      label: LIGHT_PROFILES[targetName].label,
      kelvin: Math.round(state.kelvin),
      fog: Number(state.fog.toFixed(3)),
      haze: Number(state.haze.toFixed(3)),
      exposure: Number(state.exposure.toFixed(3)),
      contrast: Number(state.contrast.toFixed(3)),
      valleyMist: Number(state.valleyMist.toFixed(3)),
      midHaze: Number(state.midHaze.toFixed(3)),
      smoke: Number(state.smoke.toFixed(3)),
      vignette: Number(state.vignette.toFixed(3)),
      shaft: Number(state.shaft.toFixed(3)),
      cloud: Number(state.cloud.toFixed(3)),
      shadowStrength: Number((override.shadowStrength ?? state.shadowStrength).toFixed(3)),
      shadowSoft: Number((override.shadowSoft ?? state.shadowSoft).toFixed(3)),
      shadowFloor: Number(state.shadowFloor.toFixed(3)),
      rimStrength: Number(state.rimStrength.toFixed(3)),
      night: Number(state.night.toFixed(3)),
      silk: [state.silk.x, state.silk.y, state.silk.z].map((v) => Number(v.toFixed(3))),
      sunOverride: Boolean(override.sunDir),
      shadowOverride: override.shadowStrength != null || override.shadowSoft != null,
      sunDir: [(override.sunDir || state.sunDir).x, (override.sunDir || state.sunDir).y, (override.sunDir || state.sunDir).z].map(
        (v) => Number(v.toFixed(3))
      ),
      rimColor: [state.rimColor.x, state.rimColor.y, state.rimColor.z].map((v) => Number(v.toFixed(3))),
      lightTint: [state.lightTint.x, state.lightTint.y, state.lightTint.z].map((v) => Number(v.toFixed(3))),
      transitioning: Boolean(transition),
      progress: transition ? Number(transition.progress.toFixed(3)) : 1,
      beats: transition ? transition.beats : 0,
    };
  }

  function listProfiles() {
    return LIGHT_PROFILE_NAMES.map((key) => {
      const p = LIGHT_PROFILES[key];
      return {
        key,
        label: p.label,
        chapters: p.chapters,
        kelvin: p.kelvin,
        fog: p.fog,
        contrast: p.contrastLabel,
        haze: Number(fogToHaze(p.fog).toFixed(3)),
        valleyMist: p.valleyMist,
        midHaze: p.midHaze,
        smoke: p.smoke,
        shaft: p.shaft,
        cloud: p.cloud,
        shadowStrength: p.shadowStrength ?? 0,
        shadowSoft: p.shadowSoft ?? 1,
        rimStrength: p.rimStrength ?? 0,
        sunDir: p.sunDir.slice(),
      };
    });
  }

  syncNightDom(initial);
  apply();

  return {
    setProfile,
    update,
    getState,
    getName: () => targetName,
    getAppliedName: () => appliedName,
    isTransitioning: () => Boolean(transition),
    listProfiles,
    setSunOverride,
    setShadowOverride,
    clearOverrides,
    /** Live, non-rounded values for tests / dev captions. */
    getRawState: () => state,
  };
}
