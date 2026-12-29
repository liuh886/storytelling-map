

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

export const TONES_DARK = {
  note: '#67c8ea',
  blue: '#7cb7f0',
  green: '#6ed49c',
  red: '#f4897b',
  orange: '#f2a463',
  amber: '#ecc45e',
  teal: '#67d1c8',
  purple: '#bda8e8',
  slate: '#a8bccf',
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
    noLayers: '暂无图层',
    layersPanelLabel: '地图图层与图例',
    layerOrderHint: '拖动左侧手柄调整叠放顺序，或聚焦手柄后按 ↑ / ↓',
    dragLayer: (title) => `拖动排序：${title}（↑ / ↓ 键移动）`,
    layerMoved: (title, pos, total) => `已将「${title}」移至第 ${pos} 位（共 ${total} 层）`,
    basemapLayers: '底图图层',
    basemapLayersHint: '显示或隐藏地形 / 海面底图细节',
    sourceShow: '来源与说明',
    sourceHide: '收起来源与说明',
    sourceCardLabel: '来源、方法与声明',
    close: '关闭',
    searchOpen: '搜索要素',
    searchClose: '关闭搜索',
    searchPlaceholder: '搜索地点、图层要素…',
    searchClear: '清空关键词',
    searchAll: '全部',
    searchNoResults: '未找到匹配的要素',
    searchHint: '输入关键词搜索，↑/↓ 选择，Enter 定位，Esc 关闭',
    searchHidden: '已隐藏',
    searchModeCard: '卡片',
    searchModeTooltip: '气泡',
    searchLoadDeferred: (n) => (n > 0 ? `加载其余 ${n} 个图层以纳入搜索` : '加载未载入图层以纳入搜索'),
    searchCopyLink: '复制定位链接',
    searchCopied: '已复制',
    searchCoords: '坐标',
    searchPinnedClose: '关闭气泡',
    searchCount: (n) => `共 ${n} 条结果`,
    searchLoading: '正在加载图层…',
    windyGfs: 'GFS',
    windyAscat: 'ASCAT',
    windyGlobal: '全球',
    windyHighRes: '区域高分',
    windyWind: '海面风场',
    windyCurrents: '表层洋流',
    windyHint: '移动鼠标至海面查看风速与流向',
    windyNote: '平滑流场可视化 · 仅供参考',
    windyBeaufort: '级',
    seascapeTitle: 'Seascape 高精度海图地形',
    seascapeHint: 'Open Waters 24-bit 地形与矢量等深线（需联网 · 仅墨卡托/地球）',
    seascapeUnsupported: '当前投影不支持 Seascape，已自动回退至离线 ETOPO1',
    seascapeDegraded: '离线或瓦片不可达，已回退至本地海底地形',
    isobathTitle: '自定义等深线（加粗与标注）',
    isobathHint: '输入 x.x 米（如 5, 12.5, 50）或点击常用水深，最多 10 条',
    isobathPlaceholder: '例如 5, 12.5, 30',
    isobathAdd: '添加',
    isobathClear: '清空',
    isobathRemove: (label) => `移除 ${label} 等深线`,
    userPolygonsTitle: '自定义多边形',
    importPolygon: '导入 Polygon',
    importPolygonFile: '选择文件',
    importPolygonPaste: '粘贴坐标',
    importPolygonDropHint: '松开鼠标以导入 GeoJSON / KML / WKT 多边形',
    importPolygonModalTitle: '粘贴 Polygon 数据',
    importPolygonModalHint: '支持 GeoJSON、KML、WKT（POLYGON/MULTIPOLYGON）或每行一个「经度, 纬度」坐标',
    importPolygonModalPlaceholder: 'POLYGON((113.8 22.1, 114.4 22.1, 114.4 22.5, 113.8 22.5, 113.8 22.1))',
    importPolygonConfirm: '叠加到地图',
    importPolygonCancel: '取消',
    importPolygonError: '未能识别有效多边形，请检查 GeoJSON / KML / WKT 或坐标格式',
    userPolygonZoom: '定位到多边形范围',
    userPolygonRemove: '移除此多边形图层',
    userPolygonColor: '更改填充与描边颜色',
    userPolygonCount: (n) => `${n} 个要素`,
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
    noLayers: 'No layers',
    layersPanelLabel: 'Map layers and legend',
    layerOrderHint: 'Drag the handle on the left to restack layers, or focus it and press ↑ / ↓',
    dragLayer: (title) => `Reorder layer: ${title} (↑ / ↓ keys)`,
    layerMoved: (title, pos, total) => `Moved "${title}" to position ${pos} of ${total}`,
    basemapLayers: 'Basemap layers',
    basemapLayersHint: 'Show or hide terrain / sea detail',
    sourceShow: 'Sources & notes',
    sourceHide: 'Collapse sources & notes',
    sourceCardLabel: 'Sources, method and disclaimer',
    close: 'Close',
    searchOpen: 'Search features',
    searchClose: 'Close search',
    searchPlaceholder: 'Search places, features…',
    searchClear: 'Clear query',
    searchAll: 'All',
    searchNoResults: 'No matching features found',
    searchHint: 'Type to search, ↑/↓ to select, Enter to locate, Esc to close',
    searchHidden: 'Hidden',
    searchModeCard: 'Card',
    searchModeTooltip: 'Tooltip',
    searchLoadDeferred: (n) => (n > 0 ? `Load ${n} more layer${n === 1 ? '' : 's'} to search` : 'Load deferred layers to search'),
    searchCopyLink: 'Copy link',
    searchCopied: 'Copied',
    searchCoords: 'Coordinates',
    searchPinnedClose: 'Close tooltip',
    searchCount: (n) => `${n} result${n === 1 ? '' : 's'}`,
    searchLoading: 'Loading layers…',
    windyGfs: 'GFS',
    windyAscat: 'ASCAT',
    windyGlobal: 'Global',
    windyHighRes: 'High-res',
    windyWind: 'Surface Wind',
    windyCurrents: 'Surface Currents',
    windyHint: 'Hover over ocean for speed & direction',
    windyNote: 'Smooth vector field · reference only',
    windyBeaufort: 'Bft',
    seascapeTitle: 'Seascape High-Res Bathymetry',
    seascapeHint: 'Open Waters 24-bit relief & vector contours (online · Mercator/Globe)',
    seascapeUnsupported: 'Seascape requires Mercator or Globe; showing offline ETOPO1',
    seascapeDegraded: 'Seascape unavailable offline; using local bathymetry',
    isobathTitle: 'Custom Isobaths (Bold & Labeled)',
    isobathHint: 'Enter x.x m depths (e.g. 5, 12.5, 50) or pick presets, up to 10',
    isobathPlaceholder: 'e.g. 5, 12.5, 30',
    isobathAdd: 'Add',
    isobathClear: 'Clear',
    isobathRemove: (label) => `Remove ${label} isobath`,
    userPolygonsTitle: 'Custom Polygons',
    importPolygon: 'Import Polygon',
    importPolygonFile: 'Open File',
    importPolygonPaste: 'Paste',
    importPolygonDropHint: 'Drop GeoJSON / KML / WKT file to overlay polygons',
    importPolygonModalTitle: 'Paste Polygon Data',
    importPolygonModalHint: 'Supports GeoJSON, KML, WKT (POLYGON/MULTIPOLYGON), or lon/lat lines',
    importPolygonModalPlaceholder: 'POLYGON((113.8 22.1, 114.4 22.1, 114.4 22.5, 113.8 22.5, 113.8 22.1))',
    importPolygonConfirm: 'Add to Map',
    importPolygonCancel: 'Cancel',
    importPolygonError: 'Could not parse a valid polygon. Check GeoJSON, KML, WKT, or coordinates.',
    userPolygonZoom: 'Zoom to polygon bounds',
    userPolygonRemove: 'Remove polygon layer',
    userPolygonColor: 'Change fill & outline color',
    userPolygonCount: (n) => `${n} feature${n === 1 ? '' : 's'}`,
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

function srgbChannelToLinear(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * srgbChannelToLinear(r) + 0.7152 * srgbChannelToLinear(g) + 0.0722 * srgbChannelToLinear(b);
}

export function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function pickReadableInk(backgroundHex, lightInk = '#ffffff', darkInk = '#09131e') {
  return contrastRatio(backgroundHex, lightInk) >= contrastRatio(backgroundHex, darkInk) ? lightInk : darkInk;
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
    onAccent: '--atlas-on-accent',
    panelBg: '--atlas-panel-bg',
    panelBorder: '--atlas-panel-border',
    shadow: '--atlas-shadow',
    shadowLg: '--atlas-shadow-lg',
    danger: '--atlas-danger',
    sea: '--atlas-sea',
    land: '--atlas-land',
    landuse: '--atlas-landuse',
    street: '--atlas-street',
    boundary: '--atlas-boundary',
    river: '--atlas-river',
    noData: '--atlas-no-data',
    fontSerif: '--atlas-font-serif',
    fontSans: '--atlas-font-sans',
  };
  for (const [key, cssVar] of Object.entries(map)) {
    if (tokens[key]) el.style.setProperty(cssVar, tokens[key]);
  }
  const surfaceHex = tokens.surface || '#ffffff';
  const [sr, sg, sb] = hexToRgb(surfaceHex);
  const isDark = relativeLuminance(surfaceHex) < 0.25;
  el.dataset.themeMode = isDark ? 'dark' : 'light';
  const accentHex = tokens.accent || '#0f6f7a';
  const onAccent = pickReadableInk(accentHex, '#ffffff', '#09131e');
  el.style.setProperty('--atlas-on-accent', onAccent);
  el.dataset.accentInk = onAccent === '#ffffff' ? 'light' : 'dark';
  el.style.setProperty('--atlas-panel-bg', `rgba(${sr}, ${sg}, ${sb}, ${isDark ? 0.85 : 0.88})`);
  el.style.setProperty(
    '--atlas-panel-border',
    isDark ? 'rgba(186, 224, 255, 0.17)' : 'rgba(255, 255, 255, 0.72)'
  );
  el.style.setProperty(
    '--atlas-shadow',
    tokens.shadow && !isDark
      ? tokens.shadow
      : isDark
        ? '0 6px 22px rgba(2, 8, 16, 0.44), 0 1px 2px rgba(2, 8, 16, 0.30)'
        : '0 4px 16px rgba(15, 26, 38, 0.10), 0 1px 2px rgba(15, 26, 38, 0.06)'
  );
  el.style.setProperty(
    '--atlas-shadow-lg',
    tokens.shadowLg && !isDark
      ? tokens.shadowLg
      : isDark
        ? '0 22px 52px rgba(1, 6, 12, 0.62), 0 2px 10px rgba(1, 6, 12, 0.38)'
        : '0 18px 44px rgba(10, 20, 32, 0.18), 0 2px 8px rgba(10, 20, 32, 0.08)'
  );
  el.style.setProperty('--atlas-danger', isDark ? '#f87171' : '#a33327');
  el.style.setProperty('--atlas-swatch-border', isDark ? 'rgba(226, 238, 248, 0.24)' : 'rgba(15, 23, 32, 0.16)');
  el.style.setProperty('--atlas-switch-thumb', isDark ? '#e8f1f8' : '#ffffff');
  el.style.setProperty('--atlas-cluster-bg', isDark ? 'rgba(10, 24, 40, 0.86)' : 'rgba(15, 23, 32, 0.72)');
  el.style.setProperty('--atlas-cluster-fg', '#f8fafc');
  const seaHex = tokens.sea || surfaceHex;
  const [er, eg, eb] = hexToRgb(seaHex);
  el.style.setProperty('--atlas-label-halo', `rgba(${er}, ${eg}, ${eb}, 0.90)`);
  el.style.setProperty('--atlas-leader-casing', isDark ? 'rgba(6, 17, 30, 0.82)' : 'rgba(255, 255, 255, 0.86)');
  const toneSet = isDark ? TONES_DARK : TONES;
  for (const [name, color] of Object.entries(toneSet)) {
    el.style.setProperty(`--atlas-tone-${name}`, color);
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
  search: '<circle cx="11" cy="11" r="6.8"/><path d="m16.2 16.2 4.3 4.3"/>',
};

export function iconMarkup(name, className = 'atlas-icon') {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

export function compassMarkup() {
  return `<svg class="atlas-compass-svg" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <circle class="atlas-compass-ring" cx="16" cy="16" r="14"/>
    <g class="atlas-compass-rotor">
      <text class="atlas-compass-n" x="16" y="9.8" text-anchor="middle">N</text>
      <path class="atlas-compass-north" d="M16 11.4 19.3 18.8 16 17.4 12.7 18.8Z"/>
      <path class="atlas-compass-south" d="M16 26.8 12.7 19.4 16 20.8 19.3 19.4Z"/>
    </g>
  </svg>`;
}
