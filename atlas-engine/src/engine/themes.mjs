/* Theme tokens and sequential color schemes shared by build, web and PNG. */

function parseHexRgb(hex) {
  let value = String(hex || '').replace('#', '').trim();
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  const num = Number.parseInt(value, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * (clamped ** (1 / 2.4)) - 0.055;
}

function rgbToOklab([r, g, b]) {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return [
    linearToSrgb(lr) * 255,
    linearToSrgb(lg) * 255,
    linearToSrgb(lb) * 255,
  ];
}

function relativeLuminance(rgb) {
  return 0.2126 * srgbToLinear(rgb[0] / 255)
    + 0.7152 * srgbToLinear(rgb[1] / 255)
    + 0.0722 * srgbToLinear(rgb[2] / 255);
}

function contrastRatio(lumA, lumB) {
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

/** Perceptually uniform OKLab interpolation between two `#rrggbb` colors. */
export function interpolateOklab(hexA, hexB, t) {
  const rgbA = parseHexRgb(hexA);
  const rgbB = parseHexRgb(hexB);
  if (!rgbA || !rgbB) return t < 0.5 ? hexA : hexB;
  const f = Math.max(0, Math.min(1, t));
  if (f === 0) return hexA;
  if (f === 1) return hexB;
  const a = rgbToOklab(rgbA);
  const b = rgbToOklab(rgbB);
  const mixed = oklabToRgb([
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ]);
  return rgbToHex(mixed[0], mixed[1], mixed[2]);
}

function deriveUiTokens(tokens) {
  const surfaceRgb = parseHexRgb(tokens.surface) || [255, 255, 255];
  const dark = relativeLuminance(surfaceRgb) < 0.25;
  const accentRgb = parseHexRgb(tokens.accent) || [15, 111, 122];
  const accentLum = relativeLuminance(accentRgb);
  const darkInk = '#09131e';
  const darkInkLum = relativeLuminance([9, 19, 30]);
  const onAccent = contrastRatio(1, accentLum) >= contrastRatio(darkInkLum, accentLum) ? '#ffffff' : darkInk;
  const alpha = dark ? 0.85 : 0.88;
  return {
    onAccent,
    panelBg: `rgba(${surfaceRgb[0]}, ${surfaceRgb[1]}, ${surfaceRgb[2]}, ${alpha})`,
    panelBorder: dark ? 'rgba(186, 224, 255, 0.16)' : 'rgba(255, 255, 255, 0.72)',
    shadow: dark
      ? '0 6px 22px rgba(2, 8, 16, 0.44), 0 1px 2px rgba(2, 8, 16, 0.30)'
      : '0 4px 16px rgba(15, 26, 38, 0.10), 0 1px 2px rgba(15, 26, 38, 0.06)',
    shadowLg: dark
      ? '0 22px 52px rgba(1, 6, 12, 0.62), 0 2px 10px rgba(1, 6, 12, 0.38)'
      : '0 18px 44px rgba(10, 20, 32, 0.18), 0 2px 8px rgba(10, 20, 32, 0.08)',
    danger: dark ? '#f87171' : '#a33327',
  };
}

export const THEMES = {
  neutral: {
    label: 'Neutral editorial',
    bg: '#f4f1ea',
    surface: '#ffffff',
    surfaceAlt: '#f7f4ec',
    ink: '#1b2430',
    muted: '#52606d',
    line: '#cbd2d8',
    accent: '#0f6f7a',
    accentText: '#0b5962',
    onAccent: '#ffffff',
    panelBg: 'rgba(255, 255, 255, 0.88)',
    panelBorder: 'rgba(255, 255, 255, 0.72)',
    shadow: '0 4px 16px rgba(15, 26, 38, 0.10), 0 1px 2px rgba(15, 26, 38, 0.06)',
    shadowLg: '0 18px 44px rgba(10, 20, 32, 0.18), 0 2px 8px rgba(10, 20, 32, 0.08)',
    danger: '#a33327',
    sea: '#dfeaf0',
    land: '#e9e5da',
    landuse: '#dde7d4',
    street: '#d3c9b4',
    boundary: '#b6c1c8',
    river: '#5b8aa3',
    noData: '#d8d4c8',
    fontSerif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
    fontSans: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  silk: {
    label: '绢本青绿',
    bg: '#f3efe6',
    surface: '#fbf8f1',
    surfaceAlt: '#eae2cf',
    ink: '#2b2417',
    muted: '#5c5340',
    line: '#c4b48d',
    accent: '#a5761a',
    accentText: '#7a5510',
    onAccent: '#09131e',
    panelBg: 'rgba(251, 248, 241, 0.88)',
    panelBorder: 'rgba(255, 252, 245, 0.74)',
    shadow: '0 4px 16px rgba(43, 36, 23, 0.10), 0 1px 2px rgba(43, 36, 23, 0.06)',
    shadowLg: '0 18px 44px rgba(43, 36, 23, 0.18), 0 2px 8px rgba(43, 36, 23, 0.08)',
    danger: '#a33327',
    sea: '#e8ebe1',
    land: '#eae2cf',
    landuse: '#dfe6d5',
    street: '#cbbf9e',
    boundary: '#b59e6e',
    river: '#5f8d9c',
    noData: '#d8cdb2',
    fontSerif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
    fontSans: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  'ocean-dark': {
    label: 'OceanHub dark',
    bg: '#06111e',
    surface: '#0d1b2a',
    surfaceAlt: '#101f31',
    ink: '#e8f1f8',
    muted: '#a9bdd0',
    line: '#2c4258',
    accent: '#38bdf8',
    accentText: '#7dd3fc',
    onAccent: '#09131e',
    panelBg: 'rgba(13, 27, 42, 0.85)',
    panelBorder: 'rgba(125, 211, 252, 0.18)',
    shadow: '0 6px 22px rgba(2, 8, 16, 0.44), 0 1px 2px rgba(2, 8, 16, 0.30)',
    shadowLg: '0 22px 52px rgba(1, 6, 12, 0.62), 0 2px 10px rgba(1, 6, 12, 0.38)',
    danger: '#f87171',
    sea: '#07182a',
    land: '#12283d',
    landuse: '#17344b',
    street: '#2b4860',
    boundary: '#34526c',
    river: '#2f7ea8',
    noData: '#26384a',
    fontSerif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
    fontSans: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  'ocean-light': {
    label: 'OceanHub light',
    bg: '#eef4f8',
    surface: '#ffffff',
    surfaceAlt: '#f1f6fa',
    ink: '#122435',
    muted: '#51677c',
    line: '#c3d3e0',
    accent: '#087f8c',
    accentText: '#0b6872',
    onAccent: '#ffffff',
    panelBg: 'rgba(255, 255, 255, 0.88)',
    panelBorder: 'rgba(255, 255, 255, 0.72)',
    shadow: '0 4px 16px rgba(12, 34, 52, 0.10), 0 1px 2px rgba(12, 34, 52, 0.06)',
    shadowLg: '0 18px 44px rgba(10, 28, 44, 0.18), 0 2px 8px rgba(10, 28, 44, 0.08)',
    danger: '#b42318',
    sea: '#d8e8f1',
    land: '#e7eef2',
    landuse: '#dbe9e2',
    street: '#c7d5df',
    boundary: '#a7bdcc',
    river: '#3d8fb0',
    noData: '#cdd8e0',
    fontSerif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
    fontSans: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
};

export const SCHEMES = {
  'mineral-green': ['#eef1e4', '#d6e0c5', '#b9cfa9', '#95ba8d', '#6f9d76', '#4f7d5c', '#3b6b58', '#2f5f7a', '#1f4660'],
  'mineral-blue': ['#eef4f8', '#cfe3ea', '#9cc7d6', '#6ba7be', '#3c84a0', '#1c6684', '#14516b', '#0f3e55', '#0b2c3f'],
  'gold-ink': ['#f6eed9', '#ead6a8', '#d8b871', '#bd9440', '#a5761a', '#7a5510', '#5c4216', '#3f2e17', '#2b2417'],
  'ocean-stage': ['#e8f3f5', '#c5e2eb', '#94c8d9', '#62abc7', '#3a8db2', '#1f7198', '#175a7d', '#124563', '#0d334b'],
  'warm-sand': ['#f8f1e3', '#efdfc0', '#e3c58f', '#d3a662', '#bf8540', '#a66929', '#85501f', '#633a19', '#42260f'],
};

export const SCHEME_IDS = Object.keys(SCHEMES);

/** Resolve a spec theme string or {preset, overrides} into a token set. */
export function resolveTheme(theme) {
  const name = typeof theme === 'string' ? theme : (theme && theme.preset) || 'neutral';
  const base = THEMES[name] || THEMES.neutral;
  const overrides = typeof theme === 'object' && theme && theme.overrides ? theme.overrides : {};
  const merged = { ...base, name: THEMES[name] ? name : 'neutral', ...overrides };
  const derived = deriveUiTokens(merged);
  return {
    ...merged,
    onAccent: overrides.onAccent || derived.onAccent,
    panelBg: overrides.panelBg || (overrides.surface ? derived.panelBg : base.panelBg || derived.panelBg),
    panelBorder: overrides.panelBorder || (overrides.surface ? derived.panelBorder : base.panelBorder || derived.panelBorder),
    shadow: overrides.shadow || base.shadow || derived.shadow,
    shadowLg: overrides.shadowLg || base.shadowLg || derived.shadowLg,
    danger: overrides.danger || base.danger || derived.danger,
  };
}

/** Pick `classes` perceptually spaced colors from a sequential scheme using OKLab blending. */
export function schemeColors(scheme, classes) {
  const palette = SCHEMES[scheme];
  if (!palette) throw new Error(`unknown color scheme "${scheme}"`);
  if (!Number.isInteger(classes) || classes < 2) throw new Error('classes must be an integer >= 2');
  if (classes === palette.length) return palette.slice();
  const maxIndex = palette.length - 1;
  const out = [];
  for (let i = 0; i < classes; i += 1) {
    if (i === 0) {
      out.push(palette[0]);
      continue;
    }
    if (i === classes - 1) {
      out.push(palette[maxIndex]);
      continue;
    }
    const pos = (i * maxIndex) / (classes - 1);
    const nearest = Math.round(pos);
    if (Math.abs(pos - nearest) < 1e-9) {
      out.push(palette[nearest]);
      continue;
    }
    const lo = Math.floor(pos);
    const hi = Math.min(maxIndex, lo + 1);
    out.push(interpolateOklab(palette[lo], palette[hi], pos - lo));
  }
  return out;
}

export function themeCssVariables(theme) {
  const derived = deriveUiTokens(theme);
  return {
    '--atlas-bg': theme.bg,
    '--atlas-surface': theme.surface,
    '--atlas-surface-alt': theme.surfaceAlt,
    '--atlas-ink': theme.ink,
    '--atlas-muted': theme.muted,
    '--atlas-line': theme.line,
    '--atlas-accent': theme.accent,
    '--atlas-accent-text': theme.accentText,
    '--atlas-on-accent': theme.onAccent || derived.onAccent,
    '--atlas-panel-bg': theme.panelBg || derived.panelBg,
    '--atlas-panel-border': theme.panelBorder || derived.panelBorder,
    '--atlas-shadow': theme.shadow || derived.shadow,
    '--atlas-shadow-lg': theme.shadowLg || derived.shadowLg,
    '--atlas-danger': theme.danger || derived.danger,
    '--atlas-sea': theme.sea,
    '--atlas-land': theme.land,
    ...(theme.landuse ? { '--atlas-landuse': theme.landuse } : {}),
    ...(theme.street ? { '--atlas-street': theme.street } : {}),
    ...(theme.boundary ? { '--atlas-boundary': theme.boundary } : {}),
    ...(theme.river ? { '--atlas-river': theme.river } : {}),
    '--atlas-no-data': theme.noData,
    '--atlas-font-serif': theme.fontSerif,
    '--atlas-font-sans': theme.fontSans,
  };
}

export function formatNumber(value, digits = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${(value / 1e8).toFixed(digits).replace(/\.0$/, '')}亿`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(digits).replace(/\.0$/, '')}万`;
  if (abs >= 1000) return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(value);
  if (abs >= 10) return value.toFixed(digits).replace(/\.0$/, '');
  return value.toFixed(Math.max(digits, 2)).replace(/0+$/, '').replace(/\.$/, '');
}
