import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, addProtocol, addProjection, importScriptInWorkers } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import {
  PROJECTIONS,
  mapLibreProjectionType,
  projectionById,
  projectionIdFromMapLibre,
  registerCustomProjections,
} from './projections.js';

const byId = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

const TONES = {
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

const UI_TEXT = {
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
    cityCardTitle: '城市档案',
    cityCardClose: '关闭城市档案',
    cityCardOpen: (name) => `打开 ${name} 城市档案`,
    cityPopulation: '常住人口',
    cityGdp: 'GDP',
    cityGrowth: 'GDP 增速',
    cityPerCapita: '人均 GDP',
    cityDensity: '人口密度',
    cityArea: '面积',
    cityLanguage: '方言',
    cityTrend: '人口趋势',
    cityAge: '年龄结构',
    cityRole: '行政层级',
    cityIndustries: '三次产业结构',
    cityFastest: '增长较快行业',
    citySlowest: '增长较慢行业',
    cityMoat: '城市护城河',
    cityRisk: '风险与收缩信号',
    cityFigures: '代表人物',
    cityMilestones: '重要里程碑',
    cityFiguresEmpty: '暂无人物档案',
    cityMilestonesEmpty: '暂无里程碑记录',
    cityNarrativeNote: '叙述与研究原文保留中文；英文模式翻译界面与指标标签。',
    cityNoData: '暂无该城市档案',
    citySummary: '城市概览',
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
    cityCardTitle: 'City dossier',
    cityCardClose: 'Close city dossier',
    cityCardOpen: (name) => `Open ${name} city dossier`,
    cityPopulation: 'Population',
    cityGdp: 'GDP',
    cityGrowth: 'GDP growth',
    cityPerCapita: 'GDP per capita',
    cityDensity: 'Density',
    cityArea: 'Area',
    cityLanguage: 'Dialect',
    cityTrend: 'Population trend',
    cityAge: 'Age structure',
    cityRole: 'Administrative role',
    cityIndustries: 'Sector structure',
    cityFastest: 'Faster-growing industries',
    citySlowest: 'Slower-growing industries',
    cityMoat: 'City moat',
    cityRisk: 'Risks & contraction signals',
    cityFigures: 'Notable figures',
    cityMilestones: 'Milestones',
    cityFiguresEmpty: 'No figure dossier yet',
    cityMilestonesEmpty: 'No milestone records yet',
    cityNarrativeNote: 'Narrative and research source text remains in Chinese; English mode translates UI and metric labels.',
    cityNoData: 'No dossier for this city yet',
    citySummary: 'City overview',
    close: 'Close',
  },
};

function uiText(locale, key, ...args) {
  const dict = UI_TEXT[locale] || UI_TEXT.en || UI_TEXT.zh;
  const value = dict[key] ?? UI_TEXT.en[key] ?? UI_TEXT.zh[key];
  return typeof value === 'function' ? value(...args) : value;
}

function localize(value, locale, fallback = 'zh') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value[locale] ?? value[fallback] ?? value.zh ?? Object.values(value).find((v) => typeof v === 'string' && v) ?? '';
  }
  return value ?? '';
}

function localizedField(props, field, baseValue, locale, fallback = 'zh') {
  if (field && locale !== fallback && props) {
    const alt = props[`${field}_${locale}`];
    if (alt !== undefined && alt !== null && String(alt).trim() !== '') return String(alt);
  }
  return baseValue ?? '';
}

function pickLocalizedProperty(props, field, locale, fallback = 'zh') {
  if (!props || !field) return undefined;
  if (locale !== fallback) {
    const alt = props[`${field}_${locale}`];
    if (alt !== undefined && alt !== null && String(alt).trim() !== '') return alt;
  }
  return props[field];
}

function applyTheme(tokens) {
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

function hexToRgb(hex, alpha = 255) {
  let value = String(hex || '#000000').replace('#', '').trim();
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const num = Number.parseInt(value, 16);
  if (!Number.isFinite(num)) return [15, 111, 122, alpha];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, alpha];
}

function svgNode(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

const ICONS = {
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

function iconMarkup(name, className = 'atlas-icon') {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

function compassMarkup() {
  return `<svg class="atlas-compass-svg" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <circle class="atlas-compass-ring" cx="16" cy="16" r="13.3"/>
    <g class="atlas-compass-rotor">
      <text class="atlas-compass-n" x="16" y="8.9" text-anchor="middle">N</text>
      <path class="atlas-compass-north" d="M16 10.6 19.3 18.6 16 17.2 12.7 18.6Z"/>
      <path class="atlas-compass-south" d="M16 27.4 12.7 19.4 16 20.8 19.3 19.4Z"/>
    </g>
  </svg>`;
}

/* --------------------------------------------------------------- legend */

function legendSwatch(item) {
  const shape = item.shape || 'square';
  const color = item.color || '#888888';
  if (shape === 'line') {
    const svg = svgNode('svg', { class: 'atlas-swatch-line', width: 28, height: 10, viewBox: '0 0 28 10', 'aria-hidden': 'true' });
    const attrs = { x1: 1, y1: 5, x2: 27, y2: 5, stroke: color, 'stroke-width': 2.2, 'stroke-linecap': 'round' };
    if (Array.isArray(item.dash) && item.dash.length) attrs['stroke-dasharray'] = item.dash.join(' ');
    svg.appendChild(svgNode('line', attrs));
    return svg;
  }
  if (shape === 'circle') {
    const swatch = document.createElement('span');
    swatch.className = 'atlas-swatch-circle';
    swatch.style.background = color;
    if (item.size) {
      const size = Math.max(8, Math.min(26, item.size));
      swatch.style.width = `${size}px`;
      swatch.style.height = `${size}px`;
    }
    return swatch;
  }
  if (shape === 'triangle' || shape === 'diamond' || shape === 'ring') {
    const svg = svgNode('svg', { class: 'atlas-swatch-icon', width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    if (shape === 'triangle') {
      svg.appendChild(svgNode('polygon', { points: '8,2.2 14,13 2,13', fill: color, stroke: item.stroke || 'none', 'stroke-width': 1 }));
    } else if (shape === 'diamond') {
      svg.appendChild(svgNode('polygon', { points: '8,1.4 14.6,8 8,14.6 1.4,8', fill: color, stroke: item.stroke || 'none', 'stroke-width': 1 }));
    } else {
      svg.appendChild(svgNode('circle', { cx: 8, cy: 8, r: 5, fill: 'none', stroke: color, 'stroke-width': 2.4 }));
    }
    return svg;
  }
  const swatch = document.createElement('span');
  swatch.className = 'atlas-swatch';
  swatch.style.background = color;
  if (item.stroke) {
    swatch.style.borderColor = item.stroke;
    swatch.style.borderWidth = '1.5px';
  }
  return swatch;
}

function isBasemapRasterLayer(layer) {
  return layer.recipe === 'raster' && (layer.id === 'bathymetry' || /bathym|basemap/i.test(String(layer.id || '')));
}

function isGraticuleLayer(layer) {
  return layer.recipe === 'lines' && /graticule/i.test(String(layer.id || ''));
}

function panelLayerList(doc) {
  return doc.layers.filter((layer) => !isBasemapRasterLayer(layer) && !isGraticuleLayer(layer));
}

function layerPanelTitle(layer, locale, defaultLocale) {
  return (
    localize(layer.title || layer.legend?.title || layer.layerLegend?.title || layer.id, locale, defaultLocale) ||
    layer.id
  );
}

function wireLayerReorder(listEl, initialOrder, onReorder, locale) {
  const rows = () => Array.from(listEl.querySelectorAll('.atlas-layer-row'));
  const currentOrder = () => rows().map((row) => row.dataset.layerId);
  const same = (a, b) => a.length === b.length && a.every((id, index) => id === b[index]);
  listEl.querySelectorAll('.atlas-layer-drag').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      const row = handle.closest('.atlas-layer-row');
      if (!row) return;
      const state = { row, pointerId: event.pointerId };
      row.classList.add('is-dragging');
      listEl.classList.add('is-reordering');
      document.body.classList.add('atlas-is-reordering');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      const onMove = (moveEvent) => {
        if (!state.row) return;
        const y = moveEvent.clientY;
        const others = rows().filter((item) => item !== state.row);
        let placed = false;
        for (const target of others) {
          const rect = target.getBoundingClientRect();
          if (y < rect.top + rect.height / 2) {
            if (state.row.nextSibling !== target) listEl.insertBefore(state.row, target);
            placed = true;
            break;
          }
        }
        if (!placed && listEl.lastElementChild !== state.row) listEl.appendChild(state.row);
      };
      const finish = () => {
        row.classList.remove('is-dragging');
        listEl.classList.remove('is-reordering');
        document.body.classList.remove('atlas-is-reordering');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        try {
          handle.releasePointerCapture(state.pointerId);
        } catch {
          /* ignore */
        }
        state.row = null;
        const nextOrder = currentOrder();
        if (!same(nextOrder, initialOrder)) onReorder(nextOrder);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    });
    handle.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const row = handle.closest('.atlas-layer-row');
      if (!row) return;
      const ids = currentOrder();
      const index = ids.indexOf(row.dataset.layerId);
      const nextIndex = event.key === 'ArrowUp' ? index - 1 : index + 1;
      if (nextIndex < 0 || nextIndex >= ids.length) return;
      const target = rows()[nextIndex];
      if (event.key === 'ArrowUp') listEl.insertBefore(row, target);
      else listEl.insertBefore(row, target.nextSibling);
      onReorder(currentOrder(), { focusLayerId: row.dataset.layerId });
    });
  });
}

function renderLegend(doc, onToggle, locale, defaultLocale, opts = {}) {
  const host = byId('atlas-legend');
  if (!host) return;
  const activeTab = opts.activeTab === 'legend' ? 'legend' : 'layers';
  const isVisible = (layerId) => (opts.getVisibility ? opts.getVisibility(layerId) : true);
  const orderedLayers = panelLayerList(doc);
  const sections = doc.layers.filter((layer) => {
    if (layer.legend?.visible === false) return false;
    const legacy = layer.layerLegend || {};
    const hasMissing =
      doc.spec.legend?.showNoData !== false &&
      legacy.missing !== undefined &&
      legacy.missing > 0 &&
      Boolean(legacy.noDataColor);
    return (legacy.items && legacy.items.length > 0) || hasMissing;
  });
  if (!orderedLayers.length && !sections.length) {
    host.hidden = true;
    return;
  }
  host.replaceChildren();
  host.setAttribute('aria-label', uiText(locale, 'layersPanelLabel'));
  host.dataset.activeTab = activeTab;

  const tabs = document.createElement('div');
  tabs.className = 'atlas-panel-tabs';
  tabs.setAttribute('role', 'tablist');
  const makeTab = (id, labelKey, count, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'atlas-panel-tab';
    button.dataset.panelTab = id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', activeTab === id ? 'true' : 'false');
    button.disabled = disabled;
    const label = document.createElement('span');
    label.textContent = uiText(locale, labelKey);
    const badge = document.createElement('span');
    badge.className = 'atlas-panel-count';
    badge.textContent = String(count);
    button.append(label, badge);
    if (!disabled) {
      button.addEventListener('click', () => {
        if (opts.onTabChange && activeTab !== id) opts.onTabChange(id);
      });
    }
    return button;
  };
  tabs.appendChild(makeTab('layers', 'layers', orderedLayers.length, false));
  const legendCount = sections.reduce((sum, layer) => {
    const legacy = layer.layerLegend || {};
    const missing =
      doc.spec.legend?.showNoData !== false && legacy.missing !== undefined && legacy.missing > 0 && legacy.noDataColor ? 1 : 0;
    return sum + (legacy.items?.length || 0) + missing;
  }, 0);
  tabs.appendChild(makeTab('legend', 'legendTab', legendCount, !sections.length));
  host.appendChild(tabs);

  const layersPanel = document.createElement('div');
  layersPanel.id = 'atlas-layer-list';
  layersPanel.className = 'atlas-layer-list';
  layersPanel.setAttribute('role', 'tabpanel');
  layersPanel.hidden = activeTab !== 'layers';
  for (const layer of orderedLayers) {
    const titleText = layerPanelTitle(layer, locale, defaultLocale);
    const visible = isVisible(layer.id);
    const row = document.createElement('div');
    row.className = `atlas-layer-row${visible ? '' : ' is-off'}`;
    row.dataset.layerId = layer.id;
    const drag = document.createElement('button');
    drag.type = 'button';
    drag.className = 'atlas-layer-drag';
    drag.setAttribute('aria-label', uiText(locale, 'dragLayer', titleText));
    drag.setAttribute('title', uiText(locale, 'layerOrderHint'));
    drag.innerHTML =
      '<svg viewBox="0 0 12 16" aria-hidden="true" focusable="false"><circle cx="3.2" cy="3.2" r="1.2"/><circle cx="8.8" cy="3.2" r="1.2"/><circle cx="3.2" cy="8" r="1.2"/><circle cx="8.8" cy="8" r="1.2"/><circle cx="3.2" cy="12.8" r="1.2"/><circle cx="8.8" cy="12.8" r="1.2"/></svg>';
    const main = document.createElement('label');
    main.className = 'atlas-layer-main';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = visible;
    input.dataset.layerToggle = layer.id;
    input.setAttribute('aria-label', uiText(locale, 'toggleLayer', titleText));
    input.addEventListener('change', () => onToggle(layer.id, input.checked));
    const name = document.createElement('span');
    name.className = 'atlas-layer-name';
    name.textContent = titleText;
    main.append(input, name);
    row.append(drag, main);
    layersPanel.appendChild(row);
  }
  if (!orderedLayers.length) {
    const empty = document.createElement('p');
    empty.className = 'atlas-panel-empty';
    empty.textContent = uiText(locale, 'legend');
    layersPanel.appendChild(empty);
  }
  host.appendChild(layersPanel);
  wireLayerReorder(layersPanel, orderedLayers.map((layer) => layer.id), (nextOrder, meta) => {
    if (opts.onReorder) opts.onReorder(nextOrder, meta);
  }, locale);

  const legendPanel = document.createElement('div');
  legendPanel.id = 'atlas-legend-items';
  legendPanel.className = 'atlas-legend-items';
  legendPanel.setAttribute('role', 'tabpanel');
  legendPanel.hidden = activeTab !== 'legend';
  for (const layer of sections) {
    const legacy = layer.layerLegend || {};
    const section = document.createElement('section');
    section.className = `atlas-legend-section${isVisible(layer.id) ? '' : ' is-off'}`;
    section.dataset.layerId = layer.id;
    const layerHead = document.createElement('h2');
    layerHead.textContent =
      localize(layer.legend?.title || legacy.title || layer.title || layer.id, locale, defaultLocale) || layer.id;
    section.appendChild(layerHead);
    const list = document.createElement('ul');
    list.className = 'atlas-legend-list';
    for (const item of legacy.items || []) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = localize(item.label, locale, defaultLocale);
      li.append(legendSwatch(item), label);
      list.appendChild(li);
    }
    if (
      doc.spec.legend?.showNoData !== false &&
      legacy.missing !== undefined &&
      legacy.missing > 0 &&
      legacy.noDataColor
    ) {
      const li = document.createElement('li');
      const swatch = document.createElement('span');
      swatch.className = 'atlas-swatch';
      swatch.style.background = legacy.noDataColor;
      const label = document.createElement('span');
      label.textContent = uiText(locale, 'noData', legacy.missing);
      li.append(swatch, label);
      list.appendChild(li);
    }
    section.appendChild(list);
    legendPanel.appendChild(section);
  }
  host.appendChild(legendPanel);
  host.hidden = false;
}

/* ------------------------------------------------------- city dossier */

function cityLocaleValue(entry, base, locale, fallback = 'zh') {
  if (!entry) return '';
  const altKey = `${base}_en`;
  if (locale !== fallback && entry[altKey] !== undefined && entry[altKey] !== null && String(entry[altKey]).trim() !== '') {
    return entry[altKey];
  }
  return entry[base] ?? '';
}

function formatCityPopulation(value, locale) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (locale === 'en') return `${(value / 100).toFixed(1)}M`;
  return `${value.toLocaleString('zh-CN')} 万`;
}

function formatCityGdp(value, locale) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (locale === 'en') return `${(value / 10000).toFixed(2)} tn CNY`;
  return `${Math.round(value).toLocaleString('zh-CN')} 亿元`;
}

function formatCityPerCapita(value, locale) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (locale === 'en') return `¥${Math.round(value * 10000).toLocaleString('en-US')}`;
  return `${value} 万元`;
}

function setupCityCard(map, doc, state, bindings, hooks = {}) {
  const config = doc.cityCard;
  if (!config || !Array.isArray(config.entries) || !config.entries.length) return null;
  const app = byId('atlas-app');
  if (!app) return null;
  const entries = config.entries;
  const matchField = config.matchField || 'name';
  const localeOf = () => state.locale || 'zh';
  const fallbackLocale = state.defaultLocale || 'zh';
  const reduceMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const index = new Map();
  for (const entry of entries) {
    const keys = [entry[matchField], entry[`${matchField}_en`], entry.name, entry.name_en];
    for (const key of keys) {
      if (key === undefined || key === null || String(key).trim() === '') continue;
      const normalized = String(key).trim();
      if (!index.has(normalized)) index.set(normalized, entry);
    }
  }

  const card = document.createElement('aside');
  card.id = 'atlas-city-card';
  card.className = 'atlas-city-card';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'false');
  card.setAttribute('aria-labelledby', 'atlas-city-card-title');
  card.innerHTML = `
    <header class="atlas-city-head">
      <div class="atlas-city-heading">
        <p class="atlas-kicker" data-city-kicker></p>
        <h2 id="atlas-city-card-title" class="atlas-city-title"></h2>
        <p class="atlas-city-sub" data-city-sub></p>
      </div>
      <button type="button" class="atlas-city-close" data-control="city-close">${iconMarkup('close')}</button>
    </header>
    <div class="atlas-city-body" data-city-body></div>`;
  app.appendChild(card);
  const kickerEl = card.querySelector('[data-city-kicker]');
  const titleEl = card.querySelector('#atlas-city-card-title');
  const subEl = card.querySelector('[data-city-sub]');
  const bodyEl = card.querySelector('[data-city-body]');
  const closeBtn = card.querySelector('[data-control="city-close"]');
  let activeEntry = null;

  function mk(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function renderEntry(entry) {
    const locale = localeOf();
    const name = cityLocaleValue(entry, 'name', locale, fallbackLocale) || entry.name || '';
    const province = cityLocaleValue(entry, 'province', locale, fallbackLocale);
    const region = cityLocaleValue(entry, 'region', locale, fallbackLocale);
    const role = entry.role ? entry.role[locale] || entry.role.zh || entry.role.en || '' : '';
    kickerEl.textContent = uiText(locale, 'cityCardTitle');
    titleEl.textContent = name;
    subEl.textContent = [province, region, role].filter(Boolean).join(' · ');
    closeBtn.setAttribute('aria-label', uiText(locale, 'cityCardClose'));
    closeBtn.setAttribute('title', uiText(locale, 'cityCardClose'));
    card.setAttribute('aria-label', `${uiText(locale, 'cityCardTitle')} · ${name}`);
    bodyEl.replaceChildren();

    const stats = document.createElement('div');
    stats.className = 'atlas-city-stats';
    const addStat = (labelKey, value, unit = '') => {
      const cell = mk('div', 'atlas-city-stat');
      cell.append(mk('span', 'atlas-city-stat-label', uiText(locale, labelKey)));
      cell.append(mk('strong', 'atlas-city-stat-value', value || '—'));
      if (unit) cell.append(mk('small', 'atlas-city-stat-unit', unit));
      stats.appendChild(cell);
    };
    addStat('cityPopulation', formatCityPopulation(entry.population_wan, locale));
    addStat('cityGdp', formatCityGdp(entry.gdp_yi, locale));
    addStat('cityGrowth', typeof entry.gdp_growth_pct === 'number' ? `${entry.gdp_growth_pct}%` : '—');
    addStat('cityPerCapita', formatCityPerCapita(entry.gdp_per_capita_wan, locale));
    addStat('cityDensity', typeof entry.density_per_km2 === 'number' ? entry.density_per_km2.toLocaleString('en-US') : '—', locale === 'en' ? '/km²' : '人/km²');
    addStat('cityArea', typeof entry.area_km2 === 'number' ? entry.area_km2.toLocaleString('en-US') : '—', 'km²');
    addStat('cityLanguage', cityLocaleValue(entry, 'language', locale, fallbackLocale) || cityLocaleValue(entry, 'language_group', locale, fallbackLocale));
    addStat('cityTrend', cityLocaleValue(entry, 'trend', locale, fallbackLocale));
    addStat('cityAge', cityLocaleValue(entry, 'age_structure', locale, fallbackLocale));
    bodyEl.appendChild(stats);

    if (typeof entry.primary_pct === 'number' && typeof entry.secondary_pct === 'number' && typeof entry.tertiary_pct === 'number') {
      const sector = mk('div', 'atlas-city-sectors');
      sector.append(mk('span', 'atlas-city-sector-label', uiText(locale, 'cityIndustries')));
      const bar = mk('div', 'atlas-city-sector-bar');
      const parts = [
        [entry.primary_pct, '#6d8a4a', locale === 'en' ? 'Primary' : '一产'],
        [entry.secondary_pct, '#a5761a', locale === 'en' ? 'Secondary' : '二产'],
        [entry.tertiary_pct, '#1f6f8a', locale === 'en' ? 'Tertiary' : '三产'],
      ];
      for (const [pct, color, label] of parts) {
        const segment = mk('span', 'atlas-city-sector-seg', `${label} ${pct}%`);
        segment.style.flex = `${Math.max(0, pct)} 0 0`;
        segment.style.background = color;
        bar.appendChild(segment);
      }
      sector.appendChild(bar);
      bodyEl.appendChild(sector);
    }

    const addListSection = (titleKey, items, renderItem) => {
      if (!Array.isArray(items) || !items.length) return;
      const section = mk('section', 'atlas-city-section');
      section.appendChild(mk('h3', 'atlas-city-section-title', uiText(locale, titleKey)));
      const list = mk('ul', 'atlas-city-list');
      for (const item of items) {
        const li = mk('li', 'atlas-city-list-item');
        renderItem(li, item);
        list.appendChild(li);
      }
      section.appendChild(list);
      bodyEl.appendChild(section);
    };
    addListSection('cityFastest', entry.fastest, (li, item) => {
      li.appendChild(mk('strong', '', item.name || ''));
      if (item.metric) li.appendChild(mk('span', 'atlas-city-metric', item.metric));
      if (item.company) li.appendChild(mk('small', '', item.company));
    });
    addListSection('citySlowest', entry.slowest, (li, item) => {
      li.appendChild(mk('strong', '', item.name || ''));
      if (item.metric) li.appendChild(mk('span', 'atlas-city-metric', item.metric));
      if (item.company) li.appendChild(mk('small', '', item.company));
    });

    const addTextSection = (titleKey, text, className = 'atlas-city-text') => {
      if (!text) return;
      const section = mk('section', 'atlas-city-section');
      section.appendChild(mk('h3', 'atlas-city-section-title', uiText(locale, titleKey)));
      section.appendChild(mk('p', className, text));
      bodyEl.appendChild(section);
    };
    addTextSection('cityMoat', entry.moat);
    addTextSection('cityRisk', entry.risk);

    const addStorySection = (titleKey, items, emptyKey, renderSummary, renderStory) => {
      const section = mk('section', 'atlas-city-section');
      section.appendChild(mk('h3', 'atlas-city-section-title', uiText(locale, titleKey)));
      if (!Array.isArray(items) || !items.length) {
        section.appendChild(mk('p', 'atlas-city-empty', uiText(locale, emptyKey)));
      } else {
        for (const item of items) {
          const details = mk('details', 'atlas-city-story');
          const summary = document.createElement('summary');
          renderSummary(summary, item);
          details.appendChild(summary);
          renderStory(details, item);
          section.appendChild(details);
        }
      }
      bodyEl.appendChild(section);
    };
    addStorySection(
      'cityFigures',
      entry.figures,
      'cityFiguresEmpty',
      (summary, item) => {
        summary.appendChild(mk('strong', '', item.name || ''));
        if (item.years) summary.appendChild(mk('span', 'atlas-city-metric', item.years));
        if (item.summary) summary.appendChild(mk('small', '', item.summary));
      },
      (details, item) => {
        if (item.story) details.appendChild(mk('p', 'atlas-city-story-text', item.story));
      }
    );
    addStorySection(
      'cityMilestones',
      entry.milestones,
      'cityMilestonesEmpty',
      (summary, item) => {
        summary.appendChild(mk('span', 'atlas-city-year', item.year || ''));
        summary.appendChild(mk('strong', '', item.event || ''));
      },
      (details, item) => {
        if (item.story) details.appendChild(mk('p', 'atlas-city-story-text', item.story));
      }
    );
    if (locale !== fallbackLocale) {
      bodyEl.appendChild(mk('p', 'atlas-city-note', uiText(locale, 'cityNarrativeNote')));
    }
    if (entry.aggregate_note) {
      bodyEl.appendChild(mk('p', 'atlas-city-note', cityLocaleValue(entry, 'aggregate_note', locale, fallbackLocale)));
    }
    bodyEl.scrollTop = 0;
  }

  function openCard(entry, opts = {}) {
    if (!entry) return false;
    activeEntry = entry;
    renderEntry(entry);
    card.hidden = false;
    document.documentElement.dataset.cityCard = 'open';
    if (hooks.onOpen) hooks.onOpen(entry);
    if (opts.focus !== false) closeBtn.focus({ preventScroll: true });
    return true;
  }

  function closeCard(opts = {}) {
    if (card.hidden) return false;
    card.hidden = true;
    delete document.documentElement.dataset.cityCard;
    const previous = activeEntry;
    activeEntry = null;
    if (hooks.onClose) hooks.onClose(previous);
    return true;
  }

  function matchEntry(props) {
    if (!props) return null;
    const keys = [props[matchField], props[`${matchField}_en`], props.name, props.name_en, props.label];
    for (const key of keys) {
      if (key === undefined || key === null) continue;
      const found = index.get(String(key).trim());
      if (found) return found;
    }
    return null;
  }

  function nearestEntry(point) {
    let best = null;
    let bestDist = 16;
    for (const entry of entries) {
      const lon = Number(entry.lon);
      const lat = Number(entry.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const projected = map.project([lon, lat]);
      const dist = Math.hypot(projected.x - point.x, projected.y - point.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = entry;
      }
    }
    return best;
  }

  map.on('click', (event) => {
    if (!event || !event.point) return;
    const interactive = [];
    for (const [layerId, mlIds] of bindings.entries()) {
      if (config.layers && !config.layers.includes(layerId)) continue;
      if (state.visibility[layerId] === false) continue;
      const layer = doc.layers.find((item) => item.id === layerId);
      if (!layer || layer.recipe === 'raster' || layer.recipe === 'labels') continue;
      for (const mlId of mlIds) {
        if (map.getLayer(mlId)) interactive.push({ layerId, mlId, order: doc.layers.indexOf(layer) });
      }
    }
    const byMl = new Map(interactive.map((item) => [item.mlId, item]));
    let features = [];
    try {
      features = map.queryRenderedFeatures(event.point, { layers: interactive.map((item) => item.mlId) });
    } catch {
      features = [];
    }
    features = features
      .filter((feature) => byMl.has(feature.layer?.id))
      .sort((a, b) => byMl.get(b.layer.id).order - byMl.get(a.layer.id).order);
    let cluster = null;
    for (const feature of features) {
      const props = feature.properties || {};
      if (Number(props.clusterCount) > 1) {
        if (!cluster) cluster = feature;
        continue;
      }
      const entry = matchEntry(props);
      if (entry) {
        openCard(entry);
        return;
      }
    }
    if (cluster && Array.isArray(cluster.geometry?.coordinates)) {
      const nextZoom = Math.min((doc.spec.view.maxZoom ?? 22), map.getZoom() + 1.6);
      map.easeTo({
        center: cluster.geometry.coordinates,
        zoom: nextZoom,
        duration: reduceMotion() ? 0 : 350,
      });
      closeCard();
      return;
    }
    const nearest = nearestEntry(event.point);
    if (nearest) {
      openCard(nearest);
      return;
    }
    closeCard();
  });

  closeBtn.addEventListener('click', () => closeCard());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !card.hidden) closeCard();
  });

  return {
    open: openCard,
    close: closeCard,
    openByName(name) {
      const entry = index.get(String(name || '').trim());
      return entry ? openCard(entry) : false;
    },
    refresh() {
      if (activeEntry) renderEntry(activeEntry);
    },
    get activeName() {
      return activeEntry ? activeEntry.name || activeEntry.name_en || '' : null;
    },
  };
}

function setupSourceCard(doc) {
  const card = byId('atlas-source-card');
  const toggle = byId('atlas-source-toggle');
  const detail = byId('atlas-source-detail');
  const label = byId('atlas-source-toggle-label');
  if (!card || !toggle || !detail) return null;
  const storageKey = `atlas-source-collapsed:${doc.spec.id || 'map'}`;
  let stored = null;
  try {
    stored = window.localStorage.getItem(storageKey);
  } catch {
    stored = null;
  }
  const firstVisit = stored === null;
  const state = { collapsed: stored === '1' };
  let currentLocale = 'zh';
  let userToggled = false;
  let autoTimer = null;

  function updateCopy(locale = 'zh') {
    if (label) label.textContent = uiText(locale, state.collapsed ? 'sourceShow' : 'sourceHide');
    card.setAttribute('aria-label', uiText(locale, 'sourceCardLabel'));
    toggle.setAttribute('aria-label', uiText(locale, state.collapsed ? 'sourceShow' : 'sourceHide'));
  }

  function apply(nextCollapsed, persist = true) {
    state.collapsed = Boolean(nextCollapsed);
    card.classList.toggle('is-collapsed', state.collapsed);
    card.dataset.collapsed = state.collapsed ? 'true' : 'false';
    detail.hidden = state.collapsed;
    toggle.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true');
    if (persist) {
      try {
        window.localStorage.setItem(storageKey, state.collapsed ? '1' : '0');
      } catch {
        /* private mode / file:// */
      }
    }
    updateCopy(currentLocale);
  }

  function setExpanded(expanded) {
    userToggled = true;
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    apply(!expanded, true);
    return true;
  }

  toggle.addEventListener('click', () => setExpanded(state.collapsed));
  apply(state.collapsed, false);
  if (firstVisit && !state.collapsed) {
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (!userToggled) apply(true, true);
    }, 4500);
  }
  return {
    get collapsed() {
      return state.collapsed;
    },
    setExpanded,
    updateText(locale) {
      currentLocale = locale;
      updateCopy(locale);
    },
  };
}

/* --------------------------------------------------------------- text */

function renderText(doc, locale = 'zh', defaultLocale = 'zh') {
  const { spec, basemap } = doc;
  const annotations = doc.annotations || spec.annotations || {};
  const title = byId('atlas-title');
  const subtitle = byId('atlas-subtitle');
  const source = byId('atlas-source');
  const notes = byId('atlas-notes');
  const asOf = byId('atlas-asof');
  const disclaimer = byId('atlas-disclaimer');
  const titleText = localize(spec.title, locale, defaultLocale);
  const subtitleText = localize(spec.subtitle, locale, defaultLocale);
  if (title) title.textContent = titleText;
  if (subtitle) {
    subtitle.textContent = subtitleText || '';
    subtitle.hidden = !subtitleText;
  }
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale;
  document.title = titleText ? `${titleText} · Map Atlas` : document.title;
  const sourceText = String(localize(annotations.source, locale, defaultLocale) || '');
  const attribution =
    basemap && basemap.attribution && !sourceText.includes(basemap.attribution)
      ? `${uiText(locale, 'basemapPrefix')}${basemap.attribution}`
      : '';
  if (source) source.textContent = `${uiText(locale, 'sourcePrefix')}${sourceText}${attribution}`;
  if (notes) {
    notes.textContent = (annotations.notes || [])
      .map((note) => localize(note, locale, defaultLocale))
      .join(' ');
  }
  if (asOf) asOf.textContent = localize(annotations.asOf, locale, defaultLocale) || '';
  const disclaimerText = localize(annotations.disclaimer, locale, defaultLocale) || '';
  if (disclaimer) {
    disclaimer.textContent = disclaimerText;
    disclaimer.hidden = !disclaimerText;
  }
  const linksHost = byId('atlas-source-links');
  if (linksHost) {
    const seen = new Set();
    const entries = (doc.sources || []).filter((source) => {
      if (!source.url || !/^https?:/i.test(source.url) || seen.has(source.url)) return false;
      seen.add(source.url);
      return true;
    });
    if (!entries.length) {
      linksHost.hidden = true;
    } else {
      linksHost.replaceChildren(document.createTextNode(uiText(locale, 'sourceLinks')));
      entries.forEach((source, index) => {
        if (index > 0) linksHost.append(document.createTextNode(' · '));
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.publisher || source.title;
        linksHost.appendChild(link);
      });
    }
  }
}

/* --------------------------------------------------------------- style */

function buildStyle(doc, projection = 'mercator') {
  const tokens = doc.theme.tokens;
  const basemap = doc.basemap || { mode: 'none' };
  const projectionSpec = { type: projection === 'globe' ? 'globe' : 'mercator' };
  if (basemap.mode === 'local-style' && basemap.style) {
    return { ...basemap.style, projection: projectionSpec };
  }
  if (basemap.mode === 'pmtiles' && basemap.file) {
    const pmtilesUrl = new URL(basemap.file, window.location.href).href;
    return {
      version: 8,
      projection: projectionSpec,
      sources: {
        basemap: {
          type: 'vector',
          url: `pmtiles://${pmtilesUrl}`,
          attribution: basemap.attribution || '',
        },
      },
      layers: [
        { id: 'atlas-bg', type: 'background', paint: { 'background-color': tokens.sea } },
        {
          id: 'atlas-earth',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'earth',
          paint: { 'fill-color': tokens.land },
        },
        {
          id: 'atlas-landuse',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landuse',
          paint: { 'fill-color': tokens.landuse, 'fill-opacity': 0.55 },
        },
        {
          id: 'atlas-water',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'water',
          paint: { 'fill-color': tokens.sea },
        },
        {
          id: 'atlas-boundaries',
          type: 'line',
          source: 'basemap',
          'source-layer': 'boundaries',
          paint: { 'line-color': tokens.boundary, 'line-opacity': 0.45, 'line-width': 0.6 },
        },
        {
          id: 'atlas-roads',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          paint: { 'line-color': tokens.street, 'line-opacity': 0.4, 'line-width': 0.4 },
        },
      ],
    };
  }
  return {
    version: 8,
    projection: projectionSpec,
    sources: {},
    layers: [{ id: 'atlas-bg', type: 'background', paint: { 'background-color': tokens.sea } }],
  };
}

/* --------------------------------------------------------- symbol icons */

function ensureShapeImage(map, key, group) {
  if (map.hasImage(key)) return;
  const size = Math.max(2, Number(group.sizePx) || 10);
  const strokeWidth = Math.max(0, Number(group.strokeWidth) || 0);
  const pad = strokeWidth + 3;
  const cssSize = size + pad * 2;
  const pixelSize = Math.ceil(cssSize * 2);
  const canvas = document.createElement('canvas');
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  const c = cssSize / 2;
  const r = Math.max(1, size / 2 - strokeWidth / 2);
  ctx.lineJoin = 'round';
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = group.strokeColor || '#ffffff';
  const shape = group.shape || 'circle';
  ctx.fillStyle = group.color || '#1f6f8a';
  const drawPath = () => {
    ctx.beginPath();
    if (shape === 'square') {
      ctx.rect(c - r, c - r, r * 2, r * 2);
    } else if (shape === 'triangle') {
      const h = r * 1.75;
      ctx.moveTo(c, c - h * 0.62);
      ctx.lineTo(c + r * 1.08, c + h * 0.45);
      ctx.lineTo(c - r * 1.08, c + h * 0.45);
      ctx.closePath();
    } else if (shape === 'diamond') {
      ctx.moveTo(c, c - r);
      ctx.lineTo(c + r, c);
      ctx.lineTo(c, c + r);
      ctx.lineTo(c - r, c);
      ctx.closePath();
    } else {
      ctx.arc(c, c, r, 0, Math.PI * 2);
    }
  };
  if (shape === 'ring') {
    const ringWidth = Math.max(1.4, strokeWidth * 1.35);
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = group.color || '#1f6f8a';
    ctx.beginPath();
    ctx.arc(c, c, Math.max(1, size / 2 - ringWidth / 2), 0, Math.PI * 2);
    ctx.stroke();
  } else {
    drawPath();
    if (strokeWidth > 0) {
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fill();
    }
  }
  const image = ctx.getImageData(0, 0, pixelSize, pixelSize);
  map.addImage(key, image, { pixelRatio: 2 });
}

/* ------------------------------------------------------------- layers */

function addPolygonLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  const groups = layer.render.groups || [];
  groups.forEach((group, gi) => {
    const filter = group.key === null || group.key === undefined ? undefined : ['==', ['get', '__atlas_cat'], group.key];
    const fillId = `atlas-fill-${layer.id}-${gi}`;
    const outlineId = `atlas-outline-${layer.id}-${gi}`;
    const fillLayer = {
      id: fillId,
      type: 'fill',
      source: sourceId,
      paint: { 'fill-color': group.color, 'fill-opacity': group.fillOpacity },
    };
    if (filter) fillLayer.filter = filter;
    map.addLayer(fillLayer);
    const outlinePaint = {
      'line-color': group.strokeColor,
      'line-width': group.strokeWidth,
      'line-opacity': group.strokeOpacity,
    };
    if (Array.isArray(group.dash) && group.dash.length) outlinePaint['line-dasharray'] = group.dash;
    const outlineLayer = {
      id: outlineId,
      type: 'line',
      source: sourceId,
      paint: outlinePaint,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
    };
    if (filter) outlineLayer.filter = filter;
    map.addLayer(outlineLayer);
    ctx.addBinding(layer.id, fillId);
    ctx.addBinding(layer.id, outlineId);
    ctx.addTooltip(fillId, layer);
    ctx.addTooltip(outlineId, layer);
  });
}

function addGraticuleSafeLine(map, layer, ctx, sourceId, group, gi) {
  const layerId = `atlas-line-${layer.id}-${gi}`;
  const filter = group.key === null || group.key === undefined ? undefined : ['==', ['get', '__atlas_cat'], group.key];
  const paint = {
    'line-color': group.color,
    'line-width': group.width,
    'line-opacity': group.opacity,
  };
  if (Array.isArray(group.dash) && group.dash.length) paint['line-dasharray'] = group.dash;
  const lineLayer = {
    id: layerId,
    type: 'line',
    source: sourceId,
    layout: { 'line-join': 'round', 'line-cap': group.lineCap || 'round' },
    paint,
  };
  if (filter) lineLayer.filter = filter;
  map.addLayer(lineLayer);
  ctx.addBinding(layer.id, layerId);
  ctx.addTooltip(layerId, layer);
}

function addLineLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  (layer.render.groups || []).forEach((group, gi) => addGraticuleSafeLine(map, layer, ctx, sourceId, group, gi));
}

function addSymbolLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  (layer.render.groups || []).forEach((group, gi) => {
    const iconKey = `atlas-icon-${layer.id}-${gi}`;
    ensureShapeImage(map, iconKey, group);
    const layerId = `atlas-symbol-${layer.id}-${gi}`;
    const filter = group.key === null || group.key === undefined ? undefined : ['==', ['get', '__atlas_cat'], group.key];
    const symbolLayer = {
      id: layerId,
      type: 'symbol',
      source: sourceId,
      layout: {
        'icon-image': iconKey,
        'icon-size': 1,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-anchor': 'center',
      },
      paint: { 'icon-opacity': group.opacity ?? 1 },
    };
    if (filter) symbolLayer.filter = filter;
    map.addLayer(symbolLayer);
    ctx.addBinding(layer.id, layerId);
    ctx.addTooltip(layerId, layer);
  });
}

function boundsCoordinates(bounds) {
  const [west, south, east, north] = bounds;
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

function projectionImageUrl(layer, projectionId) {
  const variants = layer.render.projectionImages || {};
  return variants[projectionId] || layer.render.image;
}

function addRasterLayer(map, layer, ctx, state) {
  const sourceId = `atlas-src-${layer.id}`;
  const coordinates = boundsCoordinates(layer.render.bounds);
  const url = new URL(projectionImageUrl(layer, state?.projection || 'mercator'), window.location.href).href;
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, {
      type: 'image',
      url,
      coordinates,
    });
  }
  const layerId = `atlas-raster-${layer.id}`;
  const rasterLayer = {
    id: layerId,
    type: 'raster',
    source: sourceId,
    paint: {
      'raster-opacity': layer.render.opacity ?? 0.9,
      'raster-fade-duration': 0,
      'raster-resampling': layer.render.resampling || 'linear',
    },
  };
  if (Number.isFinite(layer.render.minZoom)) rasterLayer.minzoom = layer.render.minZoom;
  if (Number.isFinite(layer.render.maxZoom)) rasterLayer.maxzoom = layer.render.maxZoom;
  map.addLayer(rasterLayer);
  ctx.addBinding(layer.id, layerId);
  if (Array.isArray(ctx.rasterLayers)) {
    ctx.rasterLayers.push({ layer, sourceId, layerId, currentUrl: url });
  }
}

function refreshRasterProjection(map, ctx, projectionId) {
  for (const entry of ctx.rasterLayers || []) {
    const source = map.getSource(entry.sourceId);
    if (!source) continue;
    const targetUrl = new URL(projectionImageUrl(entry.layer, projectionId), window.location.href).href;
    const coordinates = boundsCoordinates(entry.layer.render.bounds);
    try {
      if (entry.currentUrl !== targetUrl) {
        entry.currentUrl = targetUrl;
        if (typeof source.updateImage === 'function') {
          source.updateImage({ url: targetUrl, coordinates });
        } else if (typeof source.setCoordinates === 'function') {
          source.setCoordinates(coordinates);
        }
      } else if (typeof source.setCoordinates === 'function') {
        source.setCoordinates(coordinates);
      }
    } catch (error) {
      console.warn(`[atlas] raster projection update failed for ${entry.layer.id}`, error);
    }
  }
}

function addChoroplethLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  const fillId = `atlas-fill-${layer.id}`;
  const outlineId = `atlas-outline-${layer.id}`;
  map.addLayer({
    id: fillId,
    type: 'fill',
    source: sourceId,
    paint: {
      'fill-color': ['get', '__atlas_color'],
      'fill-opacity': layer.render.opacity,
    },
  });
  map.addLayer({
    id: outlineId,
    type: 'line',
    source: sourceId,
    paint: {
      'line-color': layer.render.strokeColor,
      'line-width': layer.render.strokeWidth,
      'line-opacity': 0.85,
    },
  });
  ctx.addBinding(layer.id, fillId);
  ctx.addBinding(layer.id, outlineId);
  ctx.addTooltip(fillId, layer);
  ctx.addTooltip(outlineId, layer);
}

/* ------------------------------------------------------------ bubble */

function createBubbleController(map, layer, getTokens) {
  const points = layer.data.points || [];
  const clusterConfig = layer.render.cluster || { enabled: false, radius: 46, maxZoom: 6 };
  const opacityOf = () => layer.render.opacity ?? 0.82;
  const pointColorOf = (point) => layer.render.color || point.color || getTokens().accent;

  function computeClusters() {
    const tokens = getTokens();
    const opacity = opacityOf();
    const zoom = map.getZoom();
    const clusterOn = clusterConfig.enabled && zoom <= clusterConfig.maxZoom;
    if (!clusterOn) {
      return points.map((point) => ({
        position: point.position,
        value: point.value,
        count: 1,
        radiusPx: point.radiusPx,
        label: point.label,
        items: [point],
        fillColor: hexToRgb(pointColorOf(point), Math.round(opacity * 255)),
      }));
    }
    const projected = points.map((point) => {
      const p = map.project(point.position);
      return { point, x: p.x, y: p.y };
    });
    const used = new Set();
    const clusters = [];
    const radius = clusterConfig.radius || 46;
    const radiusSquared = radius * radius;
    for (let i = 0; i < projected.length; i += 1) {
      if (used.has(i)) continue;
      used.add(i);
      const group = [projected[i]];
      for (let j = i + 1; j < projected.length; j += 1) {
        if (used.has(j)) continue;
        const dx = projected[j].x - projected[i].x;
        const dy = projected[j].y - projected[i].y;
        if (dx * dx + dy * dy <= radiusSquared) {
          used.add(j);
          group.push(projected[j]);
        }
      }
      const count = group.length;
      const sumX = group.reduce((acc, item) => acc + item.x, 0) / count;
      const sumY = group.reduce((acc, item) => acc + item.y, 0) / count;
      const center = map.unproject([sumX, sumY]);
      const value = group.reduce((acc, item) => acc + (Number(item.point.value) || 0), 0);
      const radiusPx = count === 1 ? group[0].point.radiusPx : Math.min(64, 12 + Math.sqrt(count) * 12);
      clusters.push({
        position: [center.lng, center.lat],
        screen: [sumX, sumY],
        value,
        count,
        radiusPx,
        label: count === 1 ? group[0].point.label : `${count} 项`,
        items: group.map((item) => item.point),
        fillColor:
          count === 1
            ? hexToRgb(pointColorOf(group[0].point), Math.round(opacity * 255))
            : hexToRgb(tokens.accent, Math.min(255, Math.round(opacity * 280))),
      });
    }
    return clusters;
  }

  return { layer, opacity: opacityOf(), labelElements: new Map(), clusters: [], computeClusters };
}

function addBubbleLayers(map, layer, ctx) {
  const sourceId = `atlas-src-bubble-${layer.id}`;
  const layerId = `atlas-bubble-${layer.id}`;
  map.addSource(sourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: layerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['get', 'radiusPx'],
      'circle-color': ['get', 'color'],
      'circle-opacity': 1,
      'circle-stroke-color': ['get', 'strokeColor'],
      'circle-stroke-width': 1.2,
      'circle-stroke-opacity': 0.9,
    },
  });
  ctx.addBinding(layer.id, layerId);
}

function updateClusterLabels(controller, labelsHost, map, visible) {
  const existing = controller.labelElements;
  if (!visible) {
    for (const [, el] of existing) el.remove();
    existing.clear();
    return;
  }
  const clusters = controller.clusters;
  const nextIds = new Set();
  clusters.forEach((cluster, index) => {
    if (cluster.count <= 1) return;
    const screen =
      cluster.screen ||
      (() => {
        const p = map.project(cluster.position);
        return [p.x, p.y];
      })();
    const id = `${controller.layer.id}-${index}`;
    nextIds.add(id);
    let el = existing.get(id);
    if (!el) {
      el = document.createElement('span');
      el.className = 'atlas-cluster-label';
      labelsHost.appendChild(el);
      existing.set(id, el);
    }
    el.textContent = String(cluster.count);
    el.style.left = `${screen[0]}px`;
    el.style.top = `${screen[1]}px`;
  });
  for (const [id, el] of existing) {
    if (!nextIds.has(id)) {
      el.remove();
      existing.delete(id);
    }
  }
}

/* ------------------------------------------------------------- labels */

function setupLabels(map, doc, ctx, state) {
  const layers = doc.layers.filter((layer) => layer.recipe === 'labels');
  if (!layers.length) return;
  const host = document.createElement('div');
  host.className = 'atlas-labels';
  host.setAttribute('aria-hidden', 'true');
  const svg = svgNode('svg', { class: 'atlas-leaders' });
  host.appendChild(svg);
  byId('atlas-map').appendChild(host);

  const entries = [];
  for (const layer of layers) {
    const labels = layer.data?.labels || [];
    const renderCfg = layer.render || {};
    for (const label of labels) {
      const el = document.createElement('div');
      const callout = Boolean(label.leader);
      const tone = String(label.tone || 'note');
      const size = ['xs', 'sm', 'md', 'lg'].includes(label.size) ? label.size : 'sm';
      if (callout) {
        el.className = `atlas-label atlas-label--callout atlas-label--${size}`;
        el.style.setProperty('--tone-color', TONES[tone] || TONES.note);
      } else {
        const plainTone = tone === 'sea' || tone === 'coord' ? tone : 'plain';
        el.className = `atlas-label atlas-label--plain atlas-label--tone-${plainTone} atlas-label--${size}`;
      }
      const main = document.createElement('span');
      main.className = 'atlas-label-main';
      main.textContent = label.text;
      el.appendChild(main);
      const sub = document.createElement('span');
      sub.className = 'atlas-label-sub';
      sub.textContent = label.sub || '';
      sub.style.display = label.sub ? '' : 'none';
      el.appendChild(sub);
      host.appendChild(el);
      let line = null;
      let lineEdge = null;
      if (callout) {
        line = svgNode('line', { class: 'atlas-leader', 'stroke-linecap': 'round' });
        line.setAttribute('stroke', TONES[tone] || TONES.note);
        svg.appendChild(line);
        lineEdge = svgNode('circle', { class: 'atlas-leader-anchor', r: 2.2, fill: TONES[tone] || TONES.note });
        svg.appendChild(lineEdge);
      }
      entries.push({
        layerId: layer.id,
        label,
        textField: renderCfg.textField || null,
        subField: renderCfg.subField || null,
        mainEl: main,
        subEl: sub,
        el,
        line,
        lineEdge,
        width: 0,
        height: 0,
      });
    }
  }

  let scheduled = false;
  const update = () => {
    scheduled = false;
    const bounds = byId('atlas-map').getBoundingClientRect();
    for (const entry of entries) {
      const visible = state.visibility[entry.layerId] !== false;
      if (!visible) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      const anchor = map.project(entry.label.position);
      const target = map.project(entry.label.labelPosition || entry.label.position);
      const margin = 60;
      const inView =
        target.x > -margin &&
        target.y > -margin &&
        target.x < bounds.width + margin &&
        target.y < bounds.height + margin;
      if (!inView) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      entry.el.style.display = '';
      const currentLocale = state.locale || state.defaultLocale || 'zh';
      const fallbackLocale = state.defaultLocale || 'zh';
      const textValue = localizedField(entry.label.properties, entry.textField, entry.label.text, currentLocale, fallbackLocale);
      const subValue = localizedField(entry.label.properties, entry.subField, entry.label.sub || '', currentLocale, fallbackLocale);
      if (entry.mainEl.textContent !== textValue) {
        entry.mainEl.textContent = textValue;
        entry.width = 0;
        entry.height = 0;
      }
      if (entry.subEl.textContent !== subValue) {
        entry.subEl.textContent = subValue;
        entry.width = 0;
        entry.height = 0;
      }
      entry.subEl.style.display = subValue ? '' : 'none';
      entry.el.style.transform = `translate(${target.x}px, ${target.y}px) translate(-50%, -50%)`;
      if (!entry.width) {
        entry.width = entry.el.offsetWidth;
        entry.height = entry.el.offsetHeight;
      }
      const halfW = entry.width / 2;
      const halfH = entry.height / 2;
      const fullyInView =
        target.x - halfW >= 0 && target.y - halfH >= 0 && target.x + halfW <= bounds.width && target.y + halfH <= bounds.height;
      if (!fullyInView) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      if (entry.line && entry.label.leader) {
        const hw = halfW;
        const hh = halfH;
        const inBox = anchor.x >= target.x - hw && anchor.x <= target.x + hw && anchor.y >= target.y - hh && anchor.y <= target.y + hh;
        let ex = Math.max(target.x - hw, Math.min(anchor.x, target.x + hw));
        let ey = Math.max(target.y - hh, Math.min(anchor.y, target.y + hh));
        if (inBox) {
          ex = target.x;
          ey = target.y;
        }
        const dist = Math.hypot(ex - anchor.x, ey - anchor.y);
        const show = dist > 5;
        entry.line.style.display = show ? '' : 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = show ? '' : 'none';
        if (show) {
          entry.line.setAttribute('x1', anchor.x.toFixed(1));
          entry.line.setAttribute('y1', anchor.y.toFixed(1));
          entry.line.setAttribute('x2', ex.toFixed(1));
          entry.line.setAttribute('y2', ey.toFixed(1));
          entry.line.setAttribute('stroke-width', '1.1');
          entry.line.setAttribute('stroke-opacity', '0.78');
          if (entry.lineEdge) {
            entry.lineEdge.setAttribute('cx', anchor.x.toFixed(1));
            entry.lineEdge.setAttribute('cy', anchor.y.toFixed(1));
          }
        }
      }
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  };
  for (const event of ['move', 'zoom', 'resize', 'moveend', 'rotate', 'pitch']) map.on(event, schedule);
  map.once('idle', schedule);
  ctx.updateLabels = update;
  ctx.scheduleLabels = schedule;
  update();
}

/* ----------------------------------------------------------- tooltips */

function setupTooltips(map, ctx, state, doc) {
  if (!ctx.tooltipLayers.length) return;
  const tip = document.createElement('div');
  tip.className = 'atlas-tooltip';
  tip.hidden = true;
  byId('atlas-app').appendChild(tip);
  let anchorEl = tip;
  const onMove = (event) => {
    const visible = ctx.tooltipLayers.filter((entry) => state.visibility[entry.layer.id] !== false);
    if (!visible.length) {
      tip.hidden = true;
      return;
    }
    let features = [];
    try {
      features = map.queryRenderedFeatures(event.point, { layers: visible.map((entry) => entry.mlId) });
    } catch {
      features = [];
    }
    if (!features.length) {
      tip.hidden = true;
      return;
    }
    // Pick the topmost spec layer among hits so point symbols / later overlays
    // win over broad polygons underneath them.
    const orderOf = new Map((doc?.layers || []).map((layer, index) => [layer.id, index]));
    let ranked = [];
    for (const item of features) {
      const matched = visible.find((candidate) => candidate.mlId === item.layer.id);
      if (!matched) continue;
      ranked.push({ feature: item, entry: matched, order: orderOf.get(matched.layer.id) ?? 0 });
    }
    if (!ranked.length) {
      tip.hidden = true;
      return;
    }
    ranked.sort((a, b) => b.order - a.order);
    const feature = ranked[0].feature;
    const entry = ranked[0].entry;
    const fields = entry.layer.tooltip || [];
    const lines = [];
    const locale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
    for (const item of fields) {
      const rawField = typeof item === 'string' ? item : item.field;
      const field = typeof rawField === 'string' ? rawField : localize(rawField, locale, fallbackLocale);
      if (!field) continue;
      const rawLabel = typeof item === 'string' ? item : item.label ?? rawField;
      const label = localize(rawLabel, locale, fallbackLocale) || field;
      const value = pickLocalizedProperty(feature.properties, field, locale, fallbackLocale);
      if (value === undefined || value === null || String(value).trim() === '') continue;
      lines.push(`${label}${uiText(locale, 'colon')}${value}`);
    }
    if (!lines.length) {
      tip.hidden = true;
      return;
    }
    tip.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = localize(entry.layer.title, locale, fallbackLocale) || entry.layer.id;
    tip.appendChild(head);
    for (const line of lines) {
      const p = document.createElement('div');
      p.textContent = line;
      tip.appendChild(p);
    }
    tip.hidden = false;
    const x = Math.max(8, Math.min(window.innerWidth - 270, event.point.x + 14));
    const y = Math.max(8, Math.min(window.innerHeight - 96, event.point.y + 14));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  map.on('mousemove', onMove);
  map.on('mouseout', () => {
    tip.hidden = true;
  });
  ctx.tooltipRoot = anchorEl;
  ctx.hideTooltip = () => {
    tip.hidden = true;
  };
}

/* --------------------------------------------------------- map chrome */

function graticuleStepForZoom(zoom) {
  if (zoom < 2.2) return 30;
  if (zoom < 3.5) return 10;
  if (zoom < 4.7) return 5;
  if (zoom < 6.2) return 2;
  if (zoom < 8.2) return 1;
  return 0.5;
}

function buildGraticuleData(step) {
  const features = [];
  const maxLat = 80;
  const dense = 5;
  for (let lon = -180 + step; lon < 180 - 1e-9; lon += step) {
    const coords = [];
    for (let lat = -maxLat; lat <= maxLat; lat += dense) coords.push([lon, lat]);
    features.push({
      type: 'Feature',
      properties: { axis: 'meridian', value: lon },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }
  const startLat = Math.ceil(-maxLat / step) * step;
  for (let lat = startLat; lat <= maxLat + 1e-9; lat += step) {
    const coords = [];
    for (let lon = -180; lon <= 180; lon += dense) coords.push([lon, lat]);
    features.push({
      type: 'Feature',
      properties: { axis: 'parallel', value: lat },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }
  return { type: 'FeatureCollection', features };
}

function formatScaleDistance(meters, locale) {
  const fmt = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 1 });
  if (meters >= 1000) return `${fmt.format(meters / 1000)} km`;
  return `${fmt.format(meters)} m`;
}

function formatLngLat(lngLat) {
  const fmt = (value, pos, neg) => `${Math.abs(value).toFixed(3)}°${value >= 0 ? pos : neg}`;
  return `${fmt(lngLat.lng, 'E', 'W')} · ${fmt(lngLat.lat, 'N', 'S')}`;
}

function setupMapChrome({
  map,
  doc,
  state,
  defaults,
  specGraticuleIds,
  styleOptions,
  getTokens,
  onStyle,
  onLayerVisibility,
  refreshRaster,
  refreshBubbles,
  updateLabels,
}) {
  const app = byId('atlas-app');
  if (!app) return null;
  const reduceMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const initialCamera = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
  const hasSpecGraticule = specGraticuleIds.length > 0;
  const dynamicSourceId = 'atlas-src-graticule-dynamic';
  const dynamicLayerId = 'atlas-graticule-dynamic';
  let dynamicStep = null;

  const controls = document.createElement('div');
  controls.id = 'atlas-map-controls';
  controls.className = 'atlas-map-controls';
  controls.setAttribute('role', 'group');
  controls.innerHTML = `
    <div class="atlas-control-stack">
      <button type="button" class="atlas-settings-btn" data-control="settings" aria-controls="atlas-settings-panel" aria-expanded="false" data-i18n-aria="settingsOpen" data-i18n-title="settings">
        ${iconMarkup('gear')}<span class="atlas-settings-label" data-i18n="settingsShort"></span>
      </button>
      <div class="atlas-control-group">
        <button type="button" class="atlas-ctrl atlas-compass" data-control="compass">${compassMarkup()}</button>
        <button type="button" class="atlas-ctrl" data-control="zoom-in" data-i18n-aria="zoomIn" data-i18n-title="zoomIn">${iconMarkup('plus')}</button>
        <button type="button" class="atlas-ctrl" data-control="zoom-out" data-i18n-aria="zoomOut" data-i18n-title="zoomOut">${iconMarkup('minus')}</button>
        <button type="button" class="atlas-ctrl" data-control="fullscreen">${iconMarkup('expand')}</button>
        <button type="button" class="atlas-ctrl" data-control="reset" data-i18n-aria="resetView" data-i18n-title="resetView">${iconMarkup('home')}</button>
      </div>
    </div>
    <div class="atlas-map-meta">
      <div class="atlas-scale" data-i18n-aria="scaleLabel" data-i18n-title="scaleLabel">
        <span class="atlas-scale-bar" aria-hidden="true"></span><span class="atlas-scale-label"></span>
      </div>
      <div class="atlas-coord" hidden data-i18n-aria="coordinatesLabel" data-i18n-title="coordinatesLabel"></div>
    </div>`;
  app.appendChild(controls);

  const panel = document.createElement('aside');
  panel.id = 'atlas-settings-panel';
  panel.className = 'atlas-settings-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'atlas-settings-title');
  panel.innerHTML = `
    <header class="atlas-settings-head">
      <div>
        <p class="atlas-kicker">MAP ATLAS</p>
        <h2 id="atlas-settings-title" class="atlas-settings-title" data-i18n="settings"></h2>
      </div>
      <button type="button" class="atlas-settings-close" data-control="settings-close" data-i18n-aria="closeSettings" data-i18n-title="closeSettings">${iconMarkup('close')}</button>
    </header>
    <section class="atlas-settings-section">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="projection"></h3>
        <p data-i18n="projectionHint"></p>
      </div>
      <div class="atlas-projection-options" role="group" data-i18n-aria="projection">
        <button type="button" class="atlas-projection-btn" data-projection="mercator">
          ${iconMarkup('flat')}
          <span class="atlas-projection-copy"><strong data-i18n="projectionMercator"></strong><small data-i18n="projectionMercatorSub"></small></span>
        </button>
        <button type="button" class="atlas-projection-btn" data-projection="globe">
          ${iconMarkup('globe')}
          <span class="atlas-projection-copy"><strong data-i18n="projectionGlobe"></strong><small data-i18n="projectionGlobeSub"></small></span>
        </button>
        <button type="button" class="atlas-projection-btn" data-projection="equirectangular">
          ${iconMarkup('equirect')}
          <span class="atlas-projection-copy"><strong data-i18n="projectionEquirectangular"></strong><small data-i18n="projectionEquirectangularSub"></small></span>
        </button>
        <button type="button" class="atlas-projection-btn" data-projection="equal-area">
          ${iconMarkup('equalArea')}
          <span class="atlas-projection-copy"><strong data-i18n="projectionEqualArea"></strong><small data-i18n="projectionEqualAreaSub"></small></span>
        </button>
      </div>
    </section>
    <section class="atlas-settings-section" data-section="basemap">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="basemap"></h3>
        <p data-i18n="basemapHint"></p>
      </div>
      <div class="atlas-basemap-grid" role="group" data-i18n-aria="styleGroup"></div>
      <div class="atlas-settings-subhead" data-basemap-layers-head>
        <h4 data-i18n="basemapLayers"></h4>
        <p data-i18n="basemapLayersHint"></p>
      </div>
      <div class="atlas-setting-rows" data-basemap-layers></div>
    </section>
    <section class="atlas-settings-section">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="mapElements"></h3>
      </div>
      <div class="atlas-setting-rows">
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong data-i18n="graticule"></strong><small data-i18n="graticuleHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="graticule" data-i18n-aria="graticule">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong data-i18n="northArrow"></strong><small data-i18n="northArrowHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="compass" data-i18n-aria="northArrow">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong data-i18n="scaleBar"></strong><small data-i18n="scaleBarHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="scale" data-i18n-aria="scaleBar">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong data-i18n="coordinates"></strong><small data-i18n="coordinatesHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="coords" data-i18n-aria="coordinates">
        </label>
      </div>
    </section>
    <footer class="atlas-settings-foot">
      <button type="button" class="atlas-settings-reset" data-control="reset-settings" data-i18n="resetSettings"></button>
    </footer>`;
  app.appendChild(panel);

  const settingsBtn = controls.querySelector('[data-control="settings"]');
  const compassBtn = controls.querySelector('[data-control="compass"]');
  const zoomInBtn = controls.querySelector('[data-control="zoom-in"]');
  const zoomOutBtn = controls.querySelector('[data-control="zoom-out"]');
  const fullscreenBtn = controls.querySelector('[data-control="fullscreen"]');
  const resetBtn = controls.querySelector('[data-control="reset"]');
  const closeBtn = panel.querySelector('[data-control="settings-close"]');
  const resetSettingsBtn = panel.querySelector('[data-control="reset-settings"]');
  const scaleEl = controls.querySelector('.atlas-scale');
  const scaleBarEl = controls.querySelector('.atlas-scale-bar');
  const scaleLabelEl = controls.querySelector('.atlas-scale-label');
  const coordEl = controls.querySelector('.atlas-coord');
  const basemapSection = panel.querySelector('[data-section="basemap"]');
  const basemapGrid = panel.querySelector('.atlas-basemap-grid');
  const projectionButtons = Array.from(panel.querySelectorAll('[data-projection]'));
  const customProjectionBlocked = Boolean(doc.basemap && doc.basemap.mode && doc.basemap.mode !== 'none');
  for (const btn of projectionButtons) {
    const projection = projectionById(btn.dataset.projection);
    if (customProjectionBlocked && projection && projection.rasterOnly) btn.disabled = true;
  }
  const switchEls = {
    graticule: panel.querySelector('[data-setting="graticule"]'),
    compass: panel.querySelector('[data-setting="compass"]'),
    scale: panel.querySelector('[data-setting="scale"]'),
    coords: panel.querySelector('[data-setting="coords"]'),
  };

  for (const option of styleOptions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'atlas-style-btn';
    btn.dataset.styleId = option.id;
    const tokens = option.tokens || {};
    btn.style.setProperty('--swatch-sea', tokens.sea || '#dfeaf0');
    btn.style.setProperty('--swatch-land', tokens.land || '#e9e5da');
    btn.style.setProperty('--swatch-accent', tokens.accent || '#0f6f7a');
    const swatch = document.createElement('span');
    swatch.className = 'atlas-style-swatch';
    if (tokens.line) swatch.style.borderColor = tokens.line;
    const copy = document.createElement('span');
    copy.className = 'atlas-style-copy';
    const titleEl = document.createElement('span');
    titleEl.className = 'atlas-style-title';
    copy.appendChild(titleEl);
    btn.append(swatch, copy);
    btn.addEventListener('click', () => onStyle(option.id));
    basemapGrid.appendChild(btn);
  }
  if (styleOptions.length <= 1 && basemapSection) basemapSection.hidden = true;

  const basemapLayersHead = panel.querySelector('[data-basemap-layers-head]');
  const basemapLayersHost = panel.querySelector('[data-basemap-layers]');
  const basemapLayerRows = [];
  for (const layer of doc.layers.filter(isBasemapRasterLayer)) {
    const row = document.createElement('label');
    row.className = 'atlas-setting-row';
    const copy = document.createElement('span');
    copy.className = 'atlas-setting-copy';
    const titleEl = document.createElement('strong');
    titleEl.textContent = localize(layer.title || layer.legend?.title || layer.id, state.locale, state.defaultLocale);
    const hint = document.createElement('small');
    hint.textContent = localize(layer.description || '', state.locale, state.defaultLocale);
    copy.append(titleEl, hint);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'atlas-switch';
    input.setAttribute('role', 'switch');
    input.dataset.layerToggle = layer.id;
    input.checked = state.visibility[layer.id] !== false;
    input.addEventListener('change', () => onLayerVisibility(layer.id, input.checked));
    row.append(copy, input);
    basemapLayersHost.appendChild(row);
    basemapLayerRows.push({ layer, titleEl, hint, input });
  }
  if (!basemapLayerRows.length) {
    if (basemapLayersHead) basemapLayersHead.hidden = true;
    if (basemapLayersHost) basemapLayersHost.hidden = true;
  }

  function syncUrl(name, value, defaultValue) {
    try {
      const url = new URL(window.location.href);
      if (String(value) === String(defaultValue)) url.searchParams.delete(name);
      else url.searchParams.set(name, value);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* file:// or sandboxed iframe: ignore */
    }
  }

  function syncSwitch(name, value) {
    const el = switchEls[name];
    if (el) el.checked = Boolean(value);
  }

  function updateCompass() {
    const bearing = Number(map.getBearing()) || 0;
    const rotor = compassBtn.querySelector('.atlas-compass-rotor');
    if (rotor) rotor.style.transform = `rotate(${-bearing}deg)`;
    compassBtn.dataset.bearing = String(Math.round(bearing));
    const label = uiText(state.locale, 'compassLabel', Math.round(((bearing % 360) + 360) % 360));
    compassBtn.setAttribute('aria-label', label);
    compassBtn.setAttribute('title', label);
    compassBtn.setAttribute('aria-pressed', Math.abs(bearing) < 0.05 ? 'true' : 'false');
  }

  function updateFullscreen() {
    const active = Boolean(document.fullscreenElement);
    fullscreenBtn.innerHTML = iconMarkup(active ? 'collapse' : 'expand');
    const key = active ? 'exitFullscreen' : 'fullscreen';
    fullscreenBtn.setAttribute('aria-label', uiText(state.locale, key));
    fullscreenBtn.setAttribute('title', uiText(state.locale, key));
  }

  function updateZoomButtons() {
    const zoom = map.getZoom();
    const maxZoom = Number.isFinite(doc.spec.view.maxZoom) ? doc.spec.view.maxZoom : 22;
    const minZoom = Number.isFinite(doc.spec.view.minZoom) ? doc.spec.view.minZoom : 0;
    zoomInBtn.disabled = zoom >= maxZoom - 0.01;
    zoomOutBtn.disabled = zoom <= minZoom + 0.01;
  }

  function updateCoordPlaceholder() {
    if (!state.coordinates) return;
    if (!coordEl.textContent) coordEl.textContent = '—';
  }

  function updateScaleBar() {
    if (!state.scaleBar) return;
    try {
      const bounds = map.getContainer().getBoundingClientRect();
      const cx = bounds.width / 2;
      const cy = bounds.height / 2;
      const target = 96;
      const a = map.unproject([cx - target / 2, cy]);
      const b = map.unproject([cx + target / 2, cy]);
      let meters = typeof map.distance === 'function' ? map.distance(a, b) : 0;
      if (!Number.isFinite(meters) || meters <= 0) {
        const p = map.unproject([cx, cy]);
        const mpp = (156543.03392 * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180))) / Math.pow(2, map.getZoom());
        meters = mpp * target;
      }
      const pow = Math.pow(10, Math.floor(Math.log10(meters)));
      const candidates = [1, 2, 5, 10].map((k) => k * pow);
      let nice = candidates[0];
      for (const candidate of candidates) {
        if (candidate <= meters * 1.001) nice = candidate;
      }
      const px = Math.max(28, Math.min(130, (nice / meters) * target));
      scaleBarEl.style.width = `${px.toFixed(1)}px`;
      scaleLabelEl.textContent = formatScaleDistance(nice, state.locale);
      scaleEl.hidden = false;
    } catch {
      scaleEl.hidden = true;
    }
  }

  function updateStyleButtons() {
    for (const button of basemapGrid.querySelectorAll('.atlas-style-btn')) {
      const option = styleOptions.find((item) => item.id === button.dataset.styleId);
      const active = button.dataset.styleId === state.style;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (option) {
        const titleEl = button.querySelector('.atlas-style-title');
        if (titleEl) titleEl.textContent = localize(option.title, state.locale, state.defaultLocale) || option.id;
        const description = localize(option.description, state.locale, state.defaultLocale);
        if (description) button.title = description;
      }
    }
    basemapGrid.setAttribute('aria-label', uiText(state.locale, 'styleGroup'));
  }

  function updateProjectionButtons() {
    for (const btn of projectionButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.projection === state.projection ? 'true' : 'false');
      if (btn.disabled) btn.title = uiText(state.locale, 'projectionUnavailable');
    }
    document.documentElement.dataset.projection = state.projection;
  }

  function refreshAfterViewChange() {
    if (refreshBubbles) refreshBubbles();
    if (updateLabels) updateLabels();
    updateScaleBar();
    updateZoomButtons();
  }

  function setProjection(projection, opts = {}) {
    const spec = projectionById(projection);
    if (!spec) return false;
    if (customProjectionBlocked && spec.rasterOnly) return false;
    const changed = state.projection !== projection;
    state.projection = projection;
    if (changed || opts.force) {
      try {
        map.setProjection({ type: spec.mapLibre });
      } catch (error) {
        console.warn('[atlas] projection switch failed', error);
      }
      if (refreshRaster) refreshRaster(projection);
    }
    updateProjectionButtons();
    document.documentElement.dataset.projection = projection;
    if (!opts.silent) syncUrl('projection', projection, defaults.projection);
    requestAnimationFrame(refreshAfterViewChange);
    if (typeof map.once === 'function') map.once('idle', refreshAfterViewChange);
    return true;
  }

  function ensureDynamicGraticule(force = false) {
    if (hasSpecGraticule || !state.graticule) return;
    const source = map.getSource(dynamicSourceId);
    if (!source || typeof source.setData !== 'function') return;
    const step = graticuleStepForZoom(map.getZoom());
    if (!force && step === dynamicStep) return;
    dynamicStep = step;
    source.setData(buildGraticuleData(step));
  }

  function setGraticule(enabled, opts = {}) {
    const next = Boolean(enabled);
    state.graticule = next;
    if (hasSpecGraticule) {
      for (const layerId of specGraticuleIds) onLayerVisibility(layerId, next);
    } else {
      if (map.getLayer(dynamicLayerId)) {
        map.setLayoutProperty(dynamicLayerId, 'visibility', next ? 'visible' : 'none');
      }
      if (next) ensureDynamicGraticule(true);
    }
    syncSwitch('graticule', next);
    if (!opts.silent) syncUrl('graticule', next ? '1' : '0', defaults.graticule ? '1' : '0');
    return true;
  }

  function setNorthArrow(enabled, opts = {}) {
    state.northArrow = Boolean(enabled);
    compassBtn.hidden = !state.northArrow;
    syncSwitch('compass', state.northArrow);
    if (!opts.silent) syncUrl('compass', state.northArrow ? '1' : '0', defaults.northArrow ? '1' : '0');
    return true;
  }

  function setScaleBar(enabled, opts = {}) {
    state.scaleBar = Boolean(enabled);
    scaleEl.hidden = !state.scaleBar;
    syncSwitch('scale', state.scaleBar);
    if (state.scaleBar) updateScaleBar();
    if (!opts.silent) syncUrl('scale', state.scaleBar ? '1' : '0', defaults.scaleBar ? '1' : '0');
    return true;
  }

  function setCoordinates(enabled, opts = {}) {
    state.coordinates = Boolean(enabled);
    coordEl.hidden = !state.coordinates;
    if (state.coordinates) updateCoordPlaceholder();
    syncSwitch('coords', state.coordinates);
    if (!opts.silent) syncUrl('coords', state.coordinates ? '1' : '0', defaults.coordinates ? '1' : '0');
    return true;
  }

  function setPanelOpen(open, opts = {}) {
    const next = Boolean(open);
    if (next && window.__atlas && typeof window.__atlas.closeCityCard === 'function') {
      window.__atlas.closeCityCard();
    }
    panel.hidden = !next;
    settingsBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    controls.classList.toggle('is-panel-open', next);
    if (next) {
      if (opts.focus !== false) closeBtn.focus({ preventScroll: true });
    } else if (opts.focus !== false) {
      settingsBtn.focus({ preventScroll: true });
    }
  }

  function updateText() {
    for (const root of [controls, panel]) {
      root.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = uiText(state.locale, el.dataset.i18n);
      });
      root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
        el.setAttribute('aria-label', uiText(state.locale, el.dataset.i18nAria));
      });
      root.querySelectorAll('[data-i18n-title]').forEach((el) => {
        el.setAttribute('title', uiText(state.locale, el.dataset.i18nTitle));
      });
    }
    controls.setAttribute('aria-label', uiText(state.locale, 'mapControls'));
    panel.setAttribute('aria-label', uiText(state.locale, 'settings'));
    for (const row of basemapLayerRows) {
      row.titleEl.textContent = localize(row.layer.title || row.layer.legend?.title || row.layer.id, state.locale, state.defaultLocale);
      row.input.checked = state.visibility[row.layer.id] !== false;
      row.input.setAttribute('aria-label', uiText(state.locale, 'toggleLayer', row.titleEl.textContent));
    }
    updateStyleButtons();
    updateProjectionButtons();
    updateCompass();
    updateFullscreen();
    updateScaleBar();
    updateCoordPlaceholder();
    if (state.coordinates && coordEl.textContent === '—') {
      coordEl.setAttribute('title', uiText(state.locale, 'coordinatesEmpty'));
    }
  }

  function onStyleChanged(styleId, opts = {}) {
    updateStyleButtons();
    const tokens = getTokens();
    if (!hasSpecGraticule && map.getLayer(dynamicLayerId)) {
      map.setPaintProperty(dynamicLayerId, 'line-color', tokens.muted || tokens.boundary || '#8a9ca6');
      map.setPaintProperty(dynamicLayerId, 'line-opacity', 0.34);
    }
    if (!opts.silent) syncUrl('style', styleId, defaults.style);
  }

  function resetSettings() {
    setProjection(defaults.projection, { silent: true });
    onStyle(defaults.style, { silent: true });
    setGraticule(defaults.graticule, { silent: true });
    setNorthArrow(defaults.northArrow, { silent: true });
    setScaleBar(defaults.scaleBar, { silent: true });
    setCoordinates(defaults.coordinates, { silent: true });
    try {
      const url = new URL(window.location.href);
      for (const key of ['projection', 'style', 'graticule', 'compass', 'scale', 'coords']) url.searchParams.delete(key);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* ignore */
    }
  }

  if (!hasSpecGraticule) {
    map.addSource(dynamicSourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: dynamicLayerId,
      type: 'line',
      source: dynamicSourceId,
      layout: { visibility: 'none' },
      paint: {
        'line-color': (getTokens().muted || getTokens().boundary) !== undefined ? getTokens().muted || getTokens().boundary : '#8a9ca6',
        'line-width': 0.65,
        'line-opacity': 0.34,
      },
    });
  }

  const scheduleScale = (() => {
    let scheduled = false;
    return () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        updateScaleBar();
        updateZoomButtons();
        updateCompass();
      });
    };
  })();

  settingsBtn.addEventListener('click', () => setPanelOpen(panel.hidden));
  closeBtn.addEventListener('click', () => setPanelOpen(false));
  resetSettingsBtn.addEventListener('click', resetSettings);
  compassBtn.addEventListener('click', () => {
    map.easeTo({ bearing: 0, pitch: 0, duration: reduceMotion() ? 0 : 360 });
  });
  zoomInBtn.addEventListener('click', () => map.zoomIn({ duration: reduceMotion() ? 0 : 220 }));
  zoomOutBtn.addEventListener('click', () => map.zoomOut({ duration: reduceMotion() ? 0 : 220 }));
  resetBtn.addEventListener('click', () => {
    map.easeTo({
      center: initialCamera.center,
      zoom: initialCamera.zoom,
      bearing: initialCamera.bearing,
      pitch: initialCamera.pitch,
      duration: reduceMotion() ? 0 : 420,
    });
  });
  fullscreenBtn.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (app.requestFullscreen) await app.requestFullscreen();
    } catch {
      /* user agent may reject fullscreen */
    }
  });
  if (typeof app.requestFullscreen !== 'function') fullscreenBtn.hidden = true;
  document.addEventListener('fullscreenchange', updateFullscreen);

  for (const btn of projectionButtons) {
    btn.addEventListener('click', () => setProjection(btn.dataset.projection));
  }
  switchEls.graticule.addEventListener('change', () => setGraticule(switchEls.graticule.checked));
  switchEls.compass.addEventListener('change', () => setNorthArrow(switchEls.compass.checked));
  switchEls.scale.addEventListener('change', () => setScaleBar(switchEls.scale.checked));
  switchEls.coords.addEventListener('change', () => setCoordinates(switchEls.coords.checked));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) setPanelOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (panel.hidden) return;
    if (panel.contains(event.target) || controls.contains(event.target)) return;
    setPanelOpen(false, { focus: false });
  });

  map.on('move', scheduleScale);
  map.on('zoom', scheduleScale);
  map.on('rotate', updateCompass);
  map.on('resize', scheduleScale);
  map.on('moveend', () => {
    updateZoomButtons();
    updateCompass();
    updateScaleBar();
    if (!hasSpecGraticule && state.graticule) ensureDynamicGraticule();
  });
  map.on('mousemove', (event) => {
    if (state.coordinates && event?.lngLat) coordEl.textContent = formatLngLat(event.lngLat);
  });
  map.on('mouseout', () => {
    if (state.coordinates) coordEl.textContent = '—';
  });

  let resizeObserver = null;
  const syncMobileControlsPosition = () => {
    if (window.innerWidth > 700) {
      controls.style.removeProperty('--atlas-controls-top');
      return;
    }
    const titleCard = document.querySelector('.atlas-title-card');
    if (!titleCard) return;
    const gap = 8;
    const top = Math.max(76, Math.round(titleCard.getBoundingClientRect().bottom + gap));
    controls.style.setProperty('--atlas-controls-top', `${top}px`);
  };
  if (typeof ResizeObserver === 'function') {
    const titleCard = document.querySelector('.atlas-title-card');
    if (titleCard) {
      resizeObserver = new ResizeObserver(syncMobileControlsPosition);
      resizeObserver.observe(titleCard);
    }
  }
  window.addEventListener('resize', syncMobileControlsPosition);

  updateProjectionButtons();
  updateText();
  setNorthArrow(state.northArrow, { silent: true });
  setScaleBar(state.scaleBar, { silent: true });
  setCoordinates(state.coordinates, { silent: true });
  syncSwitch('graticule', state.graticule);
  if (hasSpecGraticule) {
    for (const layerId of specGraticuleIds) onLayerVisibility(layerId, state.graticule);
  } else {
    const layer = map.getLayer(dynamicLayerId);
    if (layer) map.setLayoutProperty(dynamicLayerId, 'visibility', state.graticule ? 'visible' : 'none');
    if (state.graticule) ensureDynamicGraticule(true);
  }
  updateCompass();
  updateFullscreen();
  updateZoomButtons();
  updateScaleBar();
  syncMobileControlsPosition();

  return {
    setProjection,
    setGraticule,
    setNorthArrow,
    setScaleBar,
    setCoordinates,
    setPanelOpen,
    updateText,
    updateStyleButtons,
    onStyleChanged,
    resetSettings,
  };
}

/* --------------------------------------------------------------- boot */

async function boot() {
  const bootUrl = window.__ATLAS_BOOT__ || './data/map.json';
  const response = await fetch(bootUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`无法载入地图数据（${response.status}）`);
  const doc = await response.json();
  const i18n = doc.spec.i18n || {};
  const locales = Array.isArray(i18n.locales) && i18n.locales.length ? [...i18n.locales] : ['zh'];
  const defaultLocale = locales.includes(i18n.default) ? i18n.default : locales[0];
  const searchParams = new URLSearchParams(window.location.search);
  const requestedLang = searchParams.get('lang');
  const initialLocale = requestedLang && locales.includes(requestedLang) ? requestedLang : defaultLocale;
  const styleOptions = Array.isArray(doc.theme?.options) ? doc.theme.options : [];
  const defaultStyleId = doc.theme?.defaultStyle || doc.theme?.name || (styleOptions[0] && styleOptions[0].id) || 'neutral';
  const requestedStyle = searchParams.get('style');
  const boolParam = (name, fallback) => {
    const raw = searchParams.get(name);
    if (raw === null) return fallback;
    if (/^(1|true|on|yes)$/i.test(raw)) return true;
    if (/^(0|false|off|no)$/i.test(raw)) return false;
    return fallback;
  };
  const PROJECTION_IDS = PROJECTIONS.map((item) => item.id);
  const normalizeProjection = (value) => {
    if (PROJECTION_IDS.includes(value)) return value;
    const byType = PROJECTIONS.find((item) => item.mapLibre === value);
    return byType ? byType.id : null;
  };
  const specProjection = normalizeProjection(doc.spec.view?.projection) || 'mercator';
  const requestedProjection = normalizeProjection(searchParams.get('projection'));
  const initialProjection = requestedProjection || specProjection;
  const specGraticuleIds = doc.layers
    .filter((layer) => layer.recipe === 'lines' && /graticule/i.test(String(layer.id || '')))
    .map((layer) => layer.id);
  const specGraticuleDefault = specGraticuleIds.length
    ? doc.layers.filter((layer) => specGraticuleIds.includes(layer.id)).every((layer) => layer.visible !== false)
    : false;
  const state = {
    visibility: {},
    locale: initialLocale,
    defaultLocale,
    locales,
    localeLabels: i18n.labels || {},
    style: defaultStyleId,
    projection: initialProjection,
    graticule: boolParam('graticule', specGraticuleDefault),
    northArrow: boolParam('compass', true),
    scaleBar: boolParam('scale', true),
    coordinates: boolParam('coords', false),
  };
  const defaults = {
    projection: specProjection,
    style: defaultStyleId,
    graticule: specGraticuleDefault,
    northArrow: true,
    scaleBar: true,
    coordinates: false,
  };
  let activeTokens = { ...(doc.theme?.tokens || {}) };
  for (const layer of doc.layers) state.visibility[layer.id] = layer.visible !== false;
  window.__atlas = {
    ready: false,
    doc,
    map: null,
    overlay: null,
    setLayerVisibility: null,
    getLayerVisibility: () => ({ ...state.visibility }),
    setLocale: null,
    getLocale: () => state.locale,
    getLocales: () => [...state.locales],
    setStyle: null,
    getStyle: () => state.style,
    getStyles: () => styleOptions.map((option) => ({ id: option.id, title: option.title })),
    setProjection: null,
    getProjection: () => state.projection,
    getProjections: () => [...PROJECTION_IDS],
    setGraticule: null,
    getGraticule: () => state.graticule,
    getSettings: () => ({
      projection: state.projection,
      style: state.style,
      graticule: state.graticule,
      northArrow: state.northArrow,
      scaleBar: state.scaleBar,
      coordinates: state.coordinates,
    }),
  };
  applyTheme(doc.theme.tokens);
  document.documentElement.dataset.theme = state.style;
  document.documentElement.dataset.style = state.style;
  document.documentElement.dataset.projection = state.projection;
  const appEl = byId('atlas-app');
  if (appEl) appEl.dataset.legendPosition = doc.spec.legend?.position || 'bottom-left';

  registerCustomProjections(addProjection);
  try {
    await importScriptInWorkers(new URL('./atlas-projection-worker.js', import.meta.url).href);
  } catch (error) {
    console.warn('[atlas] projection worker failed to load; extra projections will be unavailable', error);
  }
  const map = new MapLibreMap({
    container: 'atlas-map',
    style: buildStyle(doc, 'mercator'),
    center: doc.spec.view.center,
    zoom: doc.spec.view.zoom,
    minZoom: doc.spec.view.minZoom ?? 0,
    maxZoom: doc.spec.view.maxZoom ?? 22,
    pitch: doc.spec.view.pitch ?? 0,
    bearing: doc.spec.view.bearing ?? 0,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    antialias: true,
    fadeDuration: 0,
  });
  window.__atlas.map = map;

  if (doc.basemap?.mode === 'pmtiles') {
    const protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }

  const labelsHost = document.createElement('div');
  labelsHost.className = 'atlas-cluster-labels';
  labelsHost.setAttribute('aria-hidden', 'true');
  byId('atlas-map').appendChild(labelsHost);

  await new Promise((resolve, reject) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    map.once('load', done);
    map.once('error', (event) => {
      if (settled) return;
      settled = true;
      reject(new Error(event && event.error ? event.error.message : '地图样式载入失败'));
    });
    setTimeout(done, 12000);
  });
  if (state.projection !== 'mercator') {
    map.setProjection({ type: mapLibreProjectionType(state.projection) });
  }

  if (doc.spec.view.fit === 'bounds' && Array.isArray(doc.spec.view.bounds)) {
    const [west, south, east, north] = doc.spec.view.bounds;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 0, duration: 0, maxZoom: doc.spec.view.maxZoom }
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  const bindings = new Map();
  const ctx = {
    tooltipLayers: [],
    tooltipRoot: null,
    bubbleControllers: [],
    rasterLayers: [],
    addBinding(layerId, mlId) {
      if (!bindings.has(layerId)) bindings.set(layerId, []);
      bindings.get(layerId).push(mlId);
    },
    addTooltip(mlId, layer) {
      if (Array.isArray(layer.tooltip) && layer.tooltip.length) {
        ctx.tooltipLayers.push({ mlId, layer });
      }
    },
  };

  // Add layers in spec order so stack order is declarative and composable.
  for (const layer of doc.layers) {
    if (layer.recipe === 'choropleth') addChoroplethLayers(map, layer, ctx);
    else if (layer.recipe === 'polygons') addPolygonLayers(map, layer, ctx);
    else if (layer.recipe === 'lines') addLineLayers(map, layer, ctx);
    else if (layer.recipe === 'symbols') addSymbolLayers(map, layer, ctx);
    else if (layer.recipe === 'raster') addRasterLayer(map, layer, ctx, state);
    else if (layer.recipe === 'labels') continue;
    else if (layer.recipe === 'bubble-cluster') {
      ctx.bubbleControllers.push(createBubbleController(map, layer, () => activeTokens));
      addBubbleLayers(map, layer, ctx);
    }
  }

  const applyVisibility = (layerId, visible) => {
    const ids = bindings.get(layerId) || [];
    for (const mlId of ids) {
      if (map.getLayer(mlId)) map.setLayoutProperty(mlId, 'visibility', visible ? 'visible' : 'none');
    }
  };
  for (const layer of doc.layers) {
    if (state.visibility[layer.id] === false) applyVisibility(layer.id, false);
  }

  let refreshBubbles = null;
  if (ctx.bubbleControllers.length) {
    refreshBubbles = () => {
      for (const controller of ctx.bubbleControllers) {
        const visible = state.visibility[controller.layer.id] !== false;
        controller.clusters = visible ? controller.computeClusters() : [];
        updateClusterLabels(controller, labelsHost, map, visible);
        const source = map.getSource(`atlas-src-bubble-${controller.layer.id}`);
        if (!source || typeof source.setData !== 'function') continue;
        const features = controller.clusters.map((cluster, index) => {
          const single = cluster.count === 1 ? cluster.items[0] : null;
          const props = single?.properties || {};
          const alpha = (cluster.fillColor[3] ?? 255) / 255;
          return {
            type: 'Feature',
            id: index,
            geometry: { type: 'Point', coordinates: cluster.position },
            properties: {
              radiusPx: cluster.radiusPx,
              color: `rgba(${cluster.fillColor[0]},${cluster.fillColor[1]},${cluster.fillColor[2]},${alpha.toFixed(3)})`,
              strokeColor: activeTokens.surface || '#ffffff',
              clusterCount: cluster.count,
              name: single ? props.name || single.label || '' : '',
              name_en: single ? props.name_en || single.label || '' : '',
              label: cluster.label || '',
              layerId: controller.layer.id,
            },
          };
        });
        source.setData({ type: 'FeatureCollection', features });
      }
    };
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        refreshBubbles();
      });
    };
    map.on('move', schedule);
    map.on('zoom', schedule);
    map.on('resize', schedule);
    map.on('moveend', schedule);
    refreshBubbles();
  }

  setupLabels(map, doc, ctx, state);
  setupTooltips(map, ctx, state, doc);

  const updateLegendState = (layerId, visible) => {
    const section = byId('atlas-legend')?.querySelector(`.atlas-legend-section[data-layer-id="${layerId}"]`);
    if (section) section.classList.toggle('is-off', !visible);
    const row = byId('atlas-legend')?.querySelector(`.atlas-layer-row[data-layer-id="${layerId}"]`);
    if (row) row.classList.toggle('is-off', !visible);
    for (const toggle of document.querySelectorAll(`input[data-layer-toggle="${layerId}"]`)) {
      toggle.checked = visible;
    }
  };

  const setLayerVisibility = (layerId, visible) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer) return false;
    const next = Boolean(visible);
    state.visibility[layerId] = next;
    applyVisibility(layerId, next);
    updateLegendState(layerId, next);
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  };
  window.__atlas.setLayerVisibility = setLayerVisibility;

  const panelState = { tab: 'layers' };

  function applyLayerOrder(nextIds) {
    const byIdMap = new Map(doc.layers.map((layer) => [layer.id, layer]));
    const nextLayers = nextIds.map((id) => byIdMap.get(id)).filter(Boolean);
    if (nextLayers.length !== doc.layers.length) return false;
    doc.layers = nextLayers;
    const flat = [];
    for (const layer of doc.layers) {
      for (const mlId of bindings.get(layer.id) || []) flat.push(mlId);
    }
    for (const mlId of flat) {
      if (map.getLayer(mlId)) map.moveLayer(mlId);
    }
    if (map.getLayer('atlas-graticule-dynamic')) map.moveLayer('atlas-graticule-dynamic');
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  }

  function renderPanel(meta = {}) {
    if (!byId('atlas-legend')) return;
    renderLegend(doc, setLayerVisibility, state.locale, state.defaultLocale, {
      activeTab: panelState.tab,
      getVisibility: (layerId) => state.visibility[layerId] !== false,
      onTabChange: (tab) => {
        panelState.tab = tab;
        renderPanel();
      },
      onReorder: (displayedIds, info) => {
        const listedSet = new Set(panelLayerList(doc).map((layer) => layer.id));
        const fullOrder = doc.layers.map((layer) => layer.id);
        const slots = [];
        fullOrder.forEach((id, index) => {
          if (listedSet.has(id)) slots.push(index);
        });
        if (slots.length !== displayedIds.length) return;
        displayedIds.forEach((id, index) => {
          fullOrder[slots[index]] = id;
        });
        if (applyLayerOrder(fullOrder)) {
          renderPanel({ focusLayerId: info?.focusLayerId || meta.focusLayerId });
        }
      },
    });
    if (meta.focusLayerId) {
      requestAnimationFrame(() => {
        const handle = byId('atlas-legend')?.querySelector(
          `.atlas-layer-row[data-layer-id="${meta.focusLayerId}"] .atlas-layer-drag`
        );
        if (handle) handle.focus({ preventScroll: true });
      });
    }
  }
  window.__atlas.getLayerOrder = () => doc.layers.map((layer) => layer.id);

  const langButtons = [];
  let langSwitch = null;
  let chrome = null;
  let sourceCard = null;
  let cityCard = null;

  function notifyParentStyle() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-style', styleId: state.style, specId: doc.spec.id }, '*');
      } catch {
        /* ignore */
      }
    }
  }

  function notifyParentReady() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-ready', locale: state.locale, styleId: state.style, specId: doc.spec.id }, '*');
      } catch {
        /* ignore */
      }
    }
  }

  function setStyle(styleId, opts = {}) {
    const option = styleOptions.find((item) => item.id === styleId);
    if (!option) return false;
    const changed = state.style !== styleId;
    state.style = styleId;
    activeTokens = { ...option.tokens, name: styleId };
    doc.theme.tokens = activeTokens;
    doc.theme.name = styleId;
    applyTheme(activeTokens);
    document.documentElement.dataset.theme = styleId;
    document.documentElement.dataset.style = styleId;

    if (map.getLayer('atlas-bg')) map.setPaintProperty('atlas-bg', 'background-color', activeTokens.sea);
    if (doc.basemap?.mode === 'pmtiles') {
      const basemapPaints = [
        ['atlas-earth', 'fill-color', activeTokens.land],
        ['atlas-landuse', 'fill-color', activeTokens.landuse],
        ['atlas-water', 'fill-color', activeTokens.sea],
        ['atlas-boundaries', 'line-color', activeTokens.boundary],
        ['atlas-roads', 'line-color', activeTokens.street],
      ];
      for (const [id, prop, value] of basemapPaints) {
        if (value && map.getLayer(id)) map.setPaintProperty(id, prop, value);
      }
    }

    for (const layer of doc.layers) {
      const variant = layer.styleVariants && layer.styleVariants[styleId];
      if (!variant) continue;
      layer.render = variant.render;
      if (variant.layerLegend) layer.layerLegend = variant.layerLegend;
      if (layer.recipe === 'polygons') {
        (layer.render.groups || []).forEach((group, gi) => {
          const fillId = `atlas-fill-${layer.id}-${gi}`;
          const outlineId = `atlas-outline-${layer.id}-${gi}`;
          if (map.getLayer(fillId)) {
            map.setPaintProperty(fillId, 'fill-color', group.color);
            map.setPaintProperty(fillId, 'fill-opacity', group.fillOpacity);
          }
          if (map.getLayer(outlineId)) {
            map.setPaintProperty(outlineId, 'line-color', group.strokeColor);
            map.setPaintProperty(outlineId, 'line-width', group.strokeWidth);
            map.setPaintProperty(outlineId, 'line-opacity', group.strokeOpacity);
          }
        });
      } else if (layer.recipe === 'lines') {
        (layer.render.groups || []).forEach((group, gi) => {
          const lineId = `atlas-line-${layer.id}-${gi}`;
          if (!map.getLayer(lineId)) return;
          map.setPaintProperty(lineId, 'line-color', group.color);
          map.setPaintProperty(lineId, 'line-width', group.width);
          map.setPaintProperty(lineId, 'line-opacity', group.opacity);
        });
      } else if (layer.recipe === 'symbols') {
        (layer.render.groups || []).forEach((group, gi) => {
          const iconKey = `atlas-icon-${layer.id}-${gi}`;
          if (map.hasImage(iconKey)) map.removeImage(iconKey);
          ensureShapeImage(map, iconKey, group);
          const symbolId = `atlas-symbol-${layer.id}-${gi}`;
          if (map.getLayer(symbolId)) map.setPaintProperty(symbolId, 'icon-opacity', group.opacity ?? 1);
        });
        map.triggerRepaint();
      } else if (layer.recipe === 'choropleth') {
        const outlineId = `atlas-outline-${layer.id}`;
        if (map.getLayer(outlineId)) {
          map.setPaintProperty(outlineId, 'line-color', layer.render.strokeColor);
          map.setPaintProperty(outlineId, 'line-width', layer.render.strokeWidth);
          map.setPaintProperty(outlineId, 'line-opacity', 0.85);
        }
        if (variant.noDataColor && layer.data?.features) {
          let changedFeatures = false;
          for (const feature of layer.data.features) {
            const props = feature?.properties;
            if (props && props.__atlas_class === -1 && props.__atlas_color !== variant.noDataColor) {
              props.__atlas_color = variant.noDataColor;
              changedFeatures = true;
            }
          }
          const source = map.getSource(`atlas-src-${layer.id}`);
          if (changedFeatures && source && typeof source.setData === 'function') source.setData(layer.data);
        }
      }
    }

    renderPanel();
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
    if (chrome) chrome.onStyleChanged(styleId, opts);
    if (changed && !opts.silent) notifyParentStyle();
    return true;
  }
  window.__atlas.setStyle = setStyle;

  function applyLocaleUi() {
    renderText(doc, state.locale, state.defaultLocale);
    renderPanel();
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    for (const button of langButtons) {
      const active = button.dataset.locale === state.locale;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (langSwitch) langSwitch.setAttribute('aria-label', uiText(state.locale, 'langGroup'));
    if (sourceCard) sourceCard.updateText(state.locale);
    if (cityCard) cityCard.refresh();
    if (chrome) chrome.updateText();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
  }

  function notifyParentLocale() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-locale', locale: state.locale, specId: doc.spec.id }, '*');
      } catch {
        /* cross-origin embed without postMessage support: ignore */
      }
    }
  }

  function setLocale(locale) {
    if (!state.locales.includes(locale) || locale === state.locale) return false;
    state.locale = locale;
    applyLocaleUi();
    notifyParentLocale();
    return true;
  }
  window.__atlas.setLocale = setLocale;
  window.addEventListener('message', (event) => {
    if (window.parent === window || event.source !== window.parent) return;
    const data = event.data;
    if (data && data.type === 'atlas-set-locale' && typeof data.locale === 'string') {
      setLocale(data.locale);
    } else if (data && data.type === 'atlas-set-style' && typeof data.styleId === 'string') {
      setStyle(data.styleId);
    } else if (data && data.type === 'atlas-set-projection' && typeof data.projection === 'string') {
      if (chrome) chrome.setProjection(data.projection);
    }
  });

  chrome = setupMapChrome({
    map,
    doc,
    state,
    defaults,
    specGraticuleIds,
    styleOptions,
    getTokens: () => activeTokens,
    onStyle: (styleId, opts) => setStyle(styleId, opts),
    onLayerVisibility: setLayerVisibility,
    refreshRaster: (projectionId) => refreshRasterProjection(map, ctx, projectionId),
    refreshBubbles: refreshBubbles ? () => refreshBubbles() : null,
    updateLabels: ctx.updateLabels || null,
  });
  if (chrome) {
    window.__atlas.setProjection = chrome.setProjection;
    window.__atlas.setGraticule = chrome.setGraticule;
    window.__atlas.setNorthArrow = chrome.setNorthArrow;
    window.__atlas.setScaleBar = chrome.setScaleBar;
    window.__atlas.setCoordinates = chrome.setCoordinates;
    window.__atlas.openSettings = chrome.setPanelOpen;
  }
  sourceCard = setupSourceCard(doc);
  if (sourceCard) {
    window.__atlas.setSourceExpanded = (expanded) => sourceCard.setExpanded(Boolean(expanded));
    window.__atlas.getSourceExpanded = () => !sourceCard.collapsed;
  }
  cityCard = setupCityCard(map, doc, state, bindings, {
    onOpen: () => {
      if (chrome) chrome.setPanelOpen(false, { focus: false });
    },
  });
  if (cityCard) {
    window.__atlas.openCityCard = (name) => cityCard.openByName(name);
    window.__atlas.closeCityCard = () => cityCard.close();
    window.__atlas.getOpenCityCard = () => cityCard.activeName;
  }

  if (state.locales.length > 1) {
    const titleCard = document.querySelector('.atlas-title-card');
    if (titleCard) {
      titleCard.classList.add('has-lang');
      langSwitch = document.createElement('div');
      langSwitch.className = 'atlas-lang-switch';
      langSwitch.setAttribute('role', 'group');
      langSwitch.setAttribute('aria-label', uiText(state.locale, 'langGroup'));
      for (const code of state.locales) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'atlas-lang-btn';
        button.dataset.locale = code;
        button.textContent = state.localeLabels[code] || (code === 'zh' ? '中' : code === 'en' ? 'EN' : code.toUpperCase());
        button.setAttribute('aria-label', uiText(defaultLocale, 'language', code));
        button.setAttribute('aria-pressed', code === state.locale ? 'true' : 'false');
        button.addEventListener('click', () => setLocale(code));
        langButtons.push(button);
        langSwitch.appendChild(button);
      }
      titleCard.appendChild(langSwitch);
    }
  }

  if (styleOptions.length > 1 && requestedStyle && requestedStyle !== state.style && styleOptions.some((option) => option.id === requestedStyle)) {
    setStyle(requestedStyle, { silent: true });
  }

  applyLocaleUi();

  const attributionNote = doc.basemap?.attribution || '';
  if (attributionNote) {
    const existing = byId('atlas-source');
    if (existing && !existing.textContent.includes(attributionNote)) {
      existing.textContent = `${existing.textContent} · 底图：${attributionNote}`;
    }
  }

  const loading = byId('atlas-loading');
  if (loading) loading.remove();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  document.documentElement.dataset.ready = 'true';
  window.__atlas.ready = true;
  notifyParentLocale();
  notifyParentStyle();
  notifyParentReady();
  window.dispatchEvent(new CustomEvent('atlas-ready'));
}

boot().catch((error) => {
  console.error('[atlas] boot failed', error);
  document.documentElement.dataset.ready = 'error';
  const loading = byId('atlas-loading');
  if (loading) {
    loading.textContent = `地图载入失败：${error.message || error}`;
    loading.classList.add('is-error');
  }
  if (window.__atlas) window.__atlas.error = String(error.message || error);
});
