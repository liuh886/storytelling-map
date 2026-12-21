

export const byId = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

export const TONES = {
  note: '#1f6f8a',
  blue: '#2f6f9f',
  green: '#2f7d54',
  red: '#b23a2b',
  orange: '#c46a28',
  amber: '#a8761f',
  teal: '#2c7e79',
  purple: '#6d5a8c',
  slate: '#5c6b76',
};

/* ----------------------------------------------------------- i18n / UI */

export const UI_TEXT = {
  zh: {
    legend: '图例',
    noData: (n) => `无数据（${n}）`,
    sourcePrefix: '来源：',
    basemapPrefix: ' · 底图：',
    sourceLinks: '数据来源链接：',
    toggleLayer: (title) => `显示或隐藏图层：${title}`,
    langGroup: '语言 / Language',
    language: (code) => (code === 'zh' ? '中文' : code === 'en' ? 'English' : code),
    styleGroup: '底图风格',
    styleLabel: '底图风格',
    colon: '：',
    mapControls: '地图控制',
    settings: '地图设置',
    settingsShort: '设置',
    closeSettings: '关闭设置',
    settingsOpen: '打开地图设置',
    projection: '投影方式',
    projectionHint: '墨卡托、三维地球、等距圆柱与等积圆柱',
    projectionMercator: '墨卡托',
    projectionMercatorSub: '平面 2D',
    projectionGlobe: '三维地球',
    projectionGlobeSub: '球体 Globe',
    projectionEquirectangular: '等距圆柱',
    projectionEquirectangularSub: 'Equirectangular',
    projectionEqualArea: '等积圆柱',
    projectionEqualAreaSub: 'Gall–Peters',
    projectionUnavailable: 'PMTiles 底图仅支持墨卡托 / 三维地球投影',
    basemap: '底图风格',
    basemapHint: '切换底图配色与面板主题',
    mapElements: '地图元素',
    graticule: '经纬网',
    graticuleHint: '显示经纬线',
    northArrow: '指北针',
    northArrowHint: '显示指北针并可点击回正北',
    scaleBar: '比例尺',
    scaleBarHint: '显示随缩放变化的距离比例尺',
    coordinates: '坐标读数',
    coordinatesHint: '悬停时显示经纬度坐标',
    resetView: '重置视图',
    resetSettings: '恢复默认设置',
    zoomIn: '放大',
    zoomOut: '缩小',
    fullscreen: '全屏',
    exitFullscreen: '退出全屏',
    compassReset: '指北针 · 点击回正北',
    compassLabel: (deg) => `指北针 · 当前朝向 ${deg}° · 点击回正北`,
    scaleLabel: '比例尺',
    coordinatesLabel: '鼠标坐标',
    coordinatesEmpty: '移动鼠标查看坐标',
    layers: '图层',
    legendTab: '图例',
    layersPanelLabel: '地图图层与图例',
    layerOrderHint: '拖动左侧手柄调整叠放顺序，或聚焦手柄后按 ↑ / ↓',
    dragLayer: (title) => `拖动排序：${title}（↑ / ↓ 键移动）`,
    basemapLayers: '底图图层',
    basemapLayersHint: '显示或隐藏地形 / 海面底图细节',
    sourceShow: '来源与说明',
    sourceHide: '收起来源与说明',
    sourceCardLabel: '来源、方法与声明',
    close: '关闭',
  },
  en: {
    legend: 'Legend',
    noData: (n) => `No data (${n})`,
    sourcePrefix: 'Source: ',
    basemapPrefix: ' · Basemap: ',
    sourceLinks: 'Sources: ',
    toggleLayer: (title) => `Show or hide layer: ${title}`,
    langGroup: 'Language',
    language: (code) => (code === 'zh' ? '中文' : code === 'en' ? 'English' : code),
    styleGroup: 'Map style',
    styleLabel: 'Map style',
    colon: ': ',
    mapControls: 'Map controls',
    settings: 'Map settings',
    settingsShort: 'Settings',
    closeSettings: 'Close settings',
    settingsOpen: 'Open map settings',
    projection: 'Projection',
    projectionHint: 'Mercator, Globe, Equirectangular and Equal-area',
    projectionMercator: 'Mercator',
    projectionMercatorSub: 'Flat 2D',
    projectionGlobe: 'Globe',
    projectionGlobeSub: '3D sphere',
    projectionEquirectangular: 'Equirectangular',
    projectionEquirectangularSub: 'Plate Carrée',
    projectionEqualArea: 'Equal-area',
    projectionEqualAreaSub: 'Gall–Peters',
    projectionUnavailable: 'PMTiles basemap supports Mercator / Globe only',
    basemap: 'Basemap style',
    basemapHint: 'Switch palette and interface theme',
    mapElements: 'Map elements',
    graticule: 'Graticule',
    graticuleHint: 'Show latitude / longitude lines',
    northArrow: 'North arrow',
    northArrowHint: 'Show compass; click to reset north',
    scaleBar: 'Scale bar',
    scaleBarHint: 'Show live distance scale',
    coordinates: 'Coordinates',
    coordinatesHint: 'Show pointer coordinates on hover',
    resetView: 'Reset view',
    resetSettings: 'Restore defaults',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit fullscreen',
    compassReset: 'North arrow · click to reset north',
    compassLabel: (deg) => `North arrow · heading ${deg}° · click to reset north`,
    scaleLabel: 'Scale',
    coordinatesLabel: 'Pointer coordinates',
    coordinatesEmpty: 'Move pointer to read coordinates',
    layers: 'Layers',
    legendTab: 'Legend',
    layersPanelLabel: 'Map layers and legend',
    layerOrderHint: 'Drag the handle on the left to restack layers, or focus it and press ↑ / ↓',
    dragLayer: (title) => `Reorder layer: ${title} (↑ / ↓ keys)`,
    basemapLayers: 'Basemap layers',
    basemapLayersHint: 'Show or hide terrain / sea detail',
    sourceShow: 'Sources & notes',
    sourceHide: 'Collapse sources & notes',
    sourceCardLabel: 'Sources, method and disclaimer',
    close: 'Close',
  },
};

export function uiText(locale, key, ...args) {
  const dict = UI_TEXT[locale] || UI_TEXT.en || UI_TEXT.zh;
  const value = dict[key] ?? UI_TEXT.en[key] ?? UI_TEXT.zh[key];
  return typeof value === 'function' ? value(...args) : value;
}

export function localize(value, locale, fallback = 'zh') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value[locale] ?? value[fallback] ?? value.zh ?? Object.values(value).find((v) => typeof v === 'string' && v) ?? '';
  }
  return value ?? '';
}

export function localizedField(props, field, baseValue, locale, fallback = 'zh') {
  if (field && locale !== fallback && props) {
    const alt = props[`${field}_${locale}`];
    if (alt !== undefined && alt !== null && String(alt).trim() !== '') return String(alt);
  }
  return baseValue ?? '';
}

export function pickLocalizedProperty(props, field, locale, fallback = 'zh') {
  if (!props || !field) return undefined;
  if (locale !== fallback) {
    const alt = props[`${field}_${locale}`];
    if (alt !== undefined && alt !== null && String(alt).trim() !== '') return alt;
  }
  return props[field];
}

export function applyTheme(tokens) {
  const el = document.documentElement;
  const map = {
    bg: '--atlas-bg',
    surface: '--atlas-surface',
    surfaceAlt: '--atlas-surface-alt',
    ink: '--atlas-ink',
    muted: '--atlas-muted',
    line: '--atlas-line',
    accent: '--atlas-accent',
    accentText: '--atlas-accent-text',
    sea: '--atlas-sea',
    land: '--atlas-land',
    noData: '--atlas-no-data',
    fontSerif: '--atlas-font-serif',
    fontSans: '--atlas-font-sans',
  };
  for (const [key, cssVar] of Object.entries(map)) {
    if (tokens[key]) el.style.setProperty(cssVar, tokens[key]);
  }
  if (tokens.accentText) el.style.setProperty('--atlas-sea-label', tokens.accentText);
}

export function hexToRgb(hex, alpha = 255) {
  let value = String(hex || '#000000').replace('#', '').trim();
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const num = Number.parseInt(value, 16);
  if (!Number.isFinite(num)) return [15, 111, 122, alpha];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, alpha];
}

export function svgNode(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

export const ICONS = {
  gear:
    '<circle cx="12" cy="12" r="3.1"/><path d="M19.2 14.8a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 8.92a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  expand: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
  collapse: '<path d="M3 8h5V3M21 8h-5V3M21 16h-5v5M3 16h5v5"/>',
  home: '<path d="M3 11.4 12 4l9 7.4"/><path d="M5.6 9.8V20h12.8V9.8"/><path d="M10 20v-5.6h4V20"/>',
  close: '<path d="M5.2 5.2 18.8 18.8M18.8 5.2 5.2 18.8"/>',
  globe:
    '<circle cx="12" cy="12" r="8.7"/><path d="M3.3 12h17.4M12 3.3c2.7 2.6 4.1 5.5 4.1 8.7s-1.4 6.1-4.1 8.7c-2.7-2.6-4.1-5.5-4.1-8.7S9.3 5.9 12 3.3Z"/>',
  flat: '<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="1.2"/><path d="M3.2 9.6h17.6M8.7 4.4v15.2"/>',
  equirect:
    '<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="1.2"/><path d="M3.2 9.5h17.6M3.2 14.5h17.6M12 4.4v15.2"/>',
  equalArea:
    '<path d="M4.2 5.6c4.4-1 11.2-1 15.6 0v12.8c-4.4 1-11.2 1-15.6 0Z"/><path d="M4.2 12h15.6M12 4.8v14.4"/>',
};

export function iconMarkup(name, className = 'atlas-icon') {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

export function compassMarkup() {
  return `<svg class="atlas-compass-svg" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <circle class="atlas-compass-ring" cx="16" cy="16" r="13.3"/>
    <g class="atlas-compass-rotor">
      <text class="atlas-compass-n" x="16" y="8.9" text-anchor="middle">N</text>
      <path class="atlas-compass-north" d="M16 10.6 19.3 18.6 16 17.2 12.7 18.6Z"/>
      <path class="atlas-compass-south" d="M16 27.4 12.7 19.4 16 20.8 19.3 19.4Z"/>
    </g>
  </svg>`;
}
