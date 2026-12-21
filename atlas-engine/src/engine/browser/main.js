import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, addProtocol } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { ScatterplotLayer } from '@deck.gl/layers';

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

function renderLegend(doc, onToggle, locale, defaultLocale) {
  const host = byId('atlas-legend');
  if (!host) return;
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
  if (!sections.length) {
    host.hidden = true;
    return;
  }
  host.replaceChildren();
  const head = document.createElement('p');
  head.className = 'atlas-legend-title';
  head.textContent = localize(doc.spec.legend?.title, locale, defaultLocale) || uiText(locale, 'legend');
  host.appendChild(head);

  for (const layer of sections) {
    const legacy = layer.layerLegend || {};
    const section = document.createElement('section');
    section.className = 'atlas-legend-section';
    section.dataset.layerId = layer.id;
    const titleText = localize(layer.legend?.title || legacy.title || layer.title || layer.id, locale, defaultLocale) || layer.id;
    if (layer.toggleable) {
      const toggle = document.createElement('label');
      toggle.className = 'atlas-legend-toggle';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = layer.visible !== false;
      input.dataset.layerToggle = layer.id;
      input.setAttribute('aria-label', uiText(locale, 'toggleLayer', titleText));
      input.addEventListener('change', () => onToggle(layer.id, input.checked));
      const span = document.createElement('span');
      span.textContent = titleText;
      toggle.append(input, span);
      section.appendChild(toggle);
    } else {
      const layerHead = document.createElement('h2');
      layerHead.textContent = titleText;
      section.appendChild(layerHead);
    }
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
    host.appendChild(section);
  }
  host.hidden = false;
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

function buildStyle(doc) {
  const tokens = doc.theme.tokens;
  const basemap = doc.basemap || { mode: 'none' };
  if (basemap.mode === 'local-style' && basemap.style) return basemap.style;
  if (basemap.mode === 'pmtiles' && basemap.file) {
    const pmtilesUrl = new URL(basemap.file, window.location.href).href;
    return {
      version: 8,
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

function addRasterLayer(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  const [west, south, east, north] = layer.render.bounds;
  const url = new URL(layer.render.image, window.location.href).href;
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, {
      type: 'image',
      url,
      coordinates: [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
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
  const opacity = layer.render.opacity ?? 0.82;
  const pointColorOf = (point) => point.color || layer.render.color || getTokens().accent;

  function computeClusters() {
    const tokens = getTokens();
    const color = layer.render.color || tokens.accent;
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

  return { layer, opacity, labelElements: new Map(), clusters: [], computeClusters };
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
  const state = {
    visibility: {},
    locale: initialLocale,
    defaultLocale,
    locales,
    localeLabels: i18n.labels || {},
    style: defaultStyleId,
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
  };
  applyTheme(doc.theme.tokens);
  document.documentElement.dataset.theme = state.style;
  document.documentElement.dataset.style = state.style;
  const appEl = byId('atlas-app');
  if (appEl) appEl.dataset.legendPosition = doc.spec.legend?.position || 'bottom-left';

  const map = new MapLibreMap({
    container: 'atlas-map',
    style: buildStyle(doc),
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
    else if (layer.recipe === 'raster') addRasterLayer(map, layer, ctx);
    else if (layer.recipe === 'labels') continue;
    else if (layer.recipe === 'bubble-cluster') {
      ctx.bubbleControllers.push(createBubbleController(map, layer, () => activeTokens));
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
    const overlay = new MapLibreOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);
    window.__atlas.overlay = overlay;
    refreshBubbles = () => {
      const deckLayers = [];
      for (const controller of ctx.bubbleControllers) {
        const visible = state.visibility[controller.layer.id] !== false;
        controller.clusters = visible ? controller.computeClusters() : [];
        updateClusterLabels(controller, labelsHost, map, visible);
        if (!visible) continue;
        const layer = controller.layer;
        deckLayers.push(
          new ScatterplotLayer({
            id: `atlas-bubble-${layer.id}`,
            data: controller.clusters,
            pickable: false,
            stroked: true,
            filled: true,
            radiusUnits: 'pixels',
            getPosition: (d) => d.position,
            getRadius: (d) => d.radiusPx,
            getFillColor: (d) => d.fillColor,
            getLineColor: hexToRgb(activeTokens.surface, 235),
            lineWidthMinPixels: 1.2,
            radiusMinPixels: 4,
            radiusMaxPixels: 96,
          })
        );
      }
      overlay.setProps({ layers: deckLayers });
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
    const toggle = document.querySelector(`input[data-layer-toggle="${layerId}"]`);
    if (toggle) toggle.checked = visible;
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

  const langButtons = [];
  const styleButtons = [];
  let langSwitch = null;
  let styleSwitchEl = null;
  let styleLabelEl = null;

  function updateStyleButtons() {
    for (const button of styleButtons) {
      const option = styleOptions.find((item) => item.id === button.dataset.styleId);
      const active = button.dataset.styleId === state.style;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (option) {
        button.textContent = localize(option.title, state.locale, defaultLocale) || option.id;
        const description = localize(option.description, state.locale, defaultLocale);
        if (description) button.title = description;
      }
    }
    if (styleSwitchEl) styleSwitchEl.setAttribute('aria-label', uiText(state.locale, 'styleGroup'));
    if (styleLabelEl) styleLabelEl.textContent = uiText(state.locale, 'styleLabel');
  }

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

    renderLegend(doc, setLayerVisibility, state.locale, state.defaultLocale);
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
    updateStyleButtons();
    if (changed && !opts.silent) notifyParentStyle();
    return true;
  }
  window.__atlas.setStyle = setStyle;

  function applyLocaleUi() {
    renderText(doc, state.locale, state.defaultLocale);
    renderLegend(doc, setLayerVisibility, state.locale, state.defaultLocale);
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    for (const button of langButtons) {
      const active = button.dataset.locale === state.locale;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (langSwitch) langSwitch.setAttribute('aria-label', uiText(state.locale, 'langGroup'));
    updateStyleButtons();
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
    }
  });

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

  if (doc.spec.styleSwitcher === true && styleOptions.length > 1) {
    const titleCard = document.querySelector('.atlas-title-card');
    if (titleCard) {
      styleSwitchEl = document.createElement('div');
      styleSwitchEl.className = 'atlas-style-switch';
      styleSwitchEl.setAttribute('role', 'group');
      styleLabelEl = document.createElement('span');
      styleLabelEl.className = 'atlas-style-label';
      styleSwitchEl.appendChild(styleLabelEl);
      for (const option of styleOptions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'atlas-style-btn';
        button.dataset.styleId = option.id;
        button.addEventListener('click', () => setStyle(option.id));
        styleButtons.push(button);
        styleSwitchEl.appendChild(button);
      }
      titleCard.appendChild(styleSwitchEl);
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
