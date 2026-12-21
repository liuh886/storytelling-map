/* Theme tokens and sequential color schemes shared by build, web and PNG. */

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
  return { ...base, name: THEMES[name] ? name : 'neutral', ...overrides };
}

/** Pick `classes` colors from a sequential scheme, preserving light→dark order. */
export function schemeColors(scheme, classes) {
  const palette = SCHEMES[scheme];
  if (!palette) throw new Error(`unknown color scheme "${scheme}"`);
  if (!Number.isInteger(classes) || classes < 2) throw new Error('classes must be an integer >= 2');
  if (classes === 1) return [palette[palette.length - 1]];
  if (classes >= palette.length) return palette.slice(-classes);
  const out = [];
  for (let i = 0; i < classes; i += 1) {
    const index = Math.round((i * (palette.length - 1)) / (classes - 1));
    out.push(palette[index]);
  }
  return out;
}

export function themeCssVariables(theme) {
  return {
    '--atlas-bg': theme.bg,
    '--atlas-surface': theme.surface,
    '--atlas-surface-alt': theme.surfaceAlt,
    '--atlas-ink': theme.ink,
    '--atlas-muted': theme.muted,
    '--atlas-line': theme.line,
    '--atlas-accent': theme.accent,
    '--atlas-accent-text': theme.accentText,
    '--atlas-sea': theme.sea,
    '--atlas-land': theme.land,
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
