/*
 * Palette.
 *
 * P0 revealed that ACES + pre-compensated albedo is the wrong working space
 * for this painting: mixing a tiny amount of pre-compensated silk (an HDR
 * value ~2.4) into a dark 石青 summit doubled its linear energy, and the
 * summit rendered as #758080 instead of #305f74. The stage is display-
 * referred: colours are the token sRGB values, lighting and pigment mixing
 * happen in sRGB, and the shaders write sRGB directly (no tone-mapping chunk).
 * The silk plane therefore lands exactly on #f3efe6, and the four required
 * verification points can hold their 青绿 values.
 */

import * as THREE from 'three';

export const TOKENS = {
  silk: '#f3efe6',
  silkDeep: '#eae2cf',
  silkHigh: '#fbf8f1',
  ink: '#2b2417',
  ink2: '#5c5340',
  ink3: '#776a52',
  water: '#e8ebe1',
  /* Cool paper for the sea: the coordinator explicitly asked for a 石青
   * wash, not the green-grey of the raw water token. */
  waterCool: '#e6edef',
  plain: '#e6d8bd',
  hill: '#b7c6a4',
  mountain: '#7c9d84',
  high: '#4e7a77',
  summit: '#305f74',
  ridge: '#f4eddd',
  shiqing: '#2f5f7a',
  shiqingLight: '#7fa6b8',
  huaqing: '#29425c',
  shilv: '#4f7d5c',
  zheshi: '#9a5a2f',
  gold: '#a5761a',
  goldLight: '#c9962e',
  vermilion: '#a33327',
  seal: '#b23a2b',
  /* Cast-shadow ink. Never black: shadowed terrain tints toward this cool
   * ink. ART_DIRECTION §3.2 also sets a floor (#6f7f70) for shadow faces;
   * the shader keeps the multiplier above that floor's relative luminance. */
  shadowInk: '#3a4a4a',
  /* 夜观舆图 tokens verbatim from ART_DIRECTION §1.4. */
  nightGround: '#12100b',
  nightSilk: '#1b1710',
  nightSurface: '#201b11',
  nightInk: '#ece2c8',
  nightInk2: '#c3b894',
  nightInk3: '#978a6b',
  nightLine: '#3d3520',
  nightLineStrong: '#57492a',
  nightGold: '#d9a83f',
  nightGoldLight: '#eebd55',
  nightGoldWash: '#6b5220',
  nightVermilion: '#d96a55',
  nightSeal: '#d97a63',
  nightShiqing: '#7fa9c4',
  nightShiqingWash: '#35566b',
  nightHuaqing: '#9fb8d6',
  nightShilv: '#86b394',
  nightShilvWash: '#33483a',
  nightZheshi: '#c08a5e',
  nightTeal: '#6fae9f',
  nightWater: '#1a1d1c',
  /* Slightly bluer than the token so water reads as 墨蓝, not olive. */
  nightWaterInk: '#131a1f',
};

export function srgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(
    ((n >> 16) & 255) / 255,
    ((n >> 8) & 255) / 255,
    (n & 255) / 255
  );
}

export function buildPalette() {
  const out = {};
  for (const [key, hex] of Object.entries(TOKENS)) out[key] = srgb(hex);
  return out;
}

/*
 * Approximate black-body colour for a light temperature, in display sRGB.
 * Tanner Helland's curve, the usual cheap approximation; only the chromatic
 * ratio matters here, so the result is normalised to its brightest channel.
 * The painting works display-referred, so these values feed shader uniforms
 * directly (see atmosphere.js).
 */
export function kelvinToRgb(kelvin) {
  const t = Math.min(40000, Math.max(1000, Number(kelvin) || 5500)) / 100;
  let r;
  let g;
  let b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return new THREE.Vector3(clamp01(r) / 255, clamp01(g) / 255, clamp01(b) / 255);
}

function clamp01(v) {
  return Math.min(255, Math.max(0, v));
}

/* Chromatic offset relative to 5600 K (the neutral reference), as a
 * multiplier around white. strength 0 → exactly white, 1 → the full curve. */
export function kelvinTint(kelvin, strength = 0.4) {
  const ref = kelvinToRgb(5600);
  const raw = kelvinToRgb(kelvin);
  const ratio = new THREE.Vector3(
    raw.x / Math.max(ref.x, 1e-4),
    raw.y / Math.max(ref.y, 1e-4),
    raw.z / Math.max(ref.z, 1e-4)
  );
  const max = Math.max(ratio.x, ratio.y, ratio.z, 1e-4);
  ratio.multiplyScalar(1 / max);
  const s = Math.min(1, Math.max(0, strength));
  return new THREE.Vector3(
    1 + (ratio.x - 1) * s,
    1 + (ratio.y - 1) * s,
    1 + (ratio.z - 1) * s
  );
}
