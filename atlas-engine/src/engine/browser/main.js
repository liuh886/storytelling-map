import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, addProtocol } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { ScatterplotLayer } from '@deck.gl/layers';

const byId = (id) => document.getElementById(id);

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
}

function hexToRgb(hex, alpha = 255) {
  let value = String(hex || '#000000').replace('#', '').trim();
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const num = Number.parseInt(value, 16);
  if (!Number.isFinite(num)) return [15, 111, 122, alpha];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, alpha];
}

function renderText(doc) {
  const { spec, basemap } = doc;
  const annotations = doc.annotations || spec.annotations || {};
  const title = byId('atlas-title');
  const subtitle = byId('atlas-subtitle');
  const source = byId('atlas-source');
  const notes = byId('atlas-notes');
  const asOf = byId('atlas-asof');
  const disclaimer = byId('atlas-disclaimer');
  if (title) title.textContent = spec.title;
  if (subtitle) {
    subtitle.textContent = spec.subtitle || '';
    subtitle.hidden = !spec.subtitle;
  }
  const sourceText = String(annotations.source || '');
  const attribution =
    basemap && basemap.attribution && !sourceText.includes(basemap.attribution)
      ? ` · 底图：${basemap.attribution}`
      : '';
  if (source) source.textContent = `来源：${sourceText}${attribution}`;
  if (notes) notes.textContent = (annotations.notes || []).join(' ');
  if (asOf) asOf.textContent = annotations.asOf || '';
  if (disclaimer) {
    disclaimer.textContent = annotations.disclaimer || '';
    disclaimer.hidden = !annotations.disclaimer;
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
      linksHost.replaceChildren(document.createTextNode('数据来源链接：'));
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

function availableSections(doc) {
  return doc.layers.filter((layer) => layer.visible !== false);
}

function renderLegend(doc) {
  const host = byId('atlas-legend');
  if (!host) return;
  const sections = availableSections(doc);
  if (!sections.length) {
    host.hidden = true;
    return;
  }
  host.replaceChildren();
  const head = document.createElement('p');
  head.className = 'atlas-legend-title';
  head.textContent = doc.spec.legend?.title || '图例';
  host.appendChild(head);

  for (const layer of sections) {
    const legacy = layer.layerLegend || {};
    const section = document.createElement('section');
    section.className = 'atlas-legend-section';
    const layerHead = document.createElement('h2');
    layerHead.textContent = layer.legend?.title || legacy.title || layer.title || layer.id;
    section.appendChild(layerHead);
    const list = document.createElement('ul');
    list.className = 'atlas-legend-list';
    for (const item of legacy.items || []) {
      const li = document.createElement('li');
      const swatch = document.createElement('span');
      swatch.className = item.shape === 'circle' ? 'atlas-swatch-circle' : 'atlas-swatch';
      swatch.style.background = item.color;
      if (item.shape === 'circle' && item.size) {
        const size = Math.max(8, Math.min(26, item.size));
        swatch.style.width = `${size}px`;
        swatch.style.height = `${size}px`;
      }
      const label = document.createElement('span');
      label.textContent = item.label;
      li.append(swatch, label);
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
      label.textContent = `无数据（${legacy.missing}）`;
      li.append(swatch, label);
      list.appendChild(li);
    }
    section.appendChild(list);
    host.appendChild(section);
  }
  host.hidden = false;
}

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

function addChoroplethLayers(map, doc) {
  for (const layer of availableSections(doc)) {
    if (layer.recipe !== 'choropleth') continue;
    const sourceId = `atlas-src-${layer.id}`;
    map.addSource(sourceId, { type: 'geojson', data: layer.data });
    map.addLayer({
      id: `atlas-fill-${layer.id}`,
      type: 'fill',
      source: sourceId,
      paint: {
        'fill-color': ['get', '__atlas_color'],
        'fill-opacity': layer.render.opacity,
      },
    });
    map.addLayer({
      id: `atlas-outline-${layer.id}`,
      type: 'line',
      source: sourceId,
      paint: {
        'line-color': layer.render.strokeColor,
        'line-width': layer.render.strokeWidth,
        'line-opacity': 0.85,
      },
    });
  }
}

function createBubbleController(map, layer, tokens, overlayState, labelsHost) {
  const points = layer.data.points || [];
  const clusterConfig = layer.render.cluster || { enabled: false, radius: 46, maxZoom: 6 };
  const color = layer.render.color || tokens.accent;
  const opacity = layer.render.opacity ?? 0.82;

  function computeClusters() {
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
        fillColor: hexToRgb(point.color || color, Math.round(opacity * 255)),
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
      const radiusPx =
        count === 1
          ? group[0].point.radiusPx
          : Math.min(64, 12 + Math.sqrt(count) * 12);
      clusters.push({
        position: [center.lng, center.lat],
        screen: [sumX, sumY],
        value,
        count,
        radiusPx,
        label: count === 1 ? group[0].point.label : `${count} 项`,
        items: group.map((item) => item.point),
        fillColor: count === 1 ? hexToRgb(color, Math.round(opacity * 255)) : hexToRgb(tokens.accent, Math.min(255, Math.round(opacity * 280))),
      });
    }
    return clusters;
  }

  return {
    layer,
    color,
    opacity,
    labelElements: new Map(),
    clusters: [],
    computeClusters,
  };
}

function updateClusterLabels(controller, labelsHost, map) {
  const clusters = controller.clusters;
  const existing = controller.labelElements;
  const nextIds = new Set();
  clusters.forEach((cluster, index) => {
    if (cluster.count <= 1) return;
    const screen = cluster.screen || (() => {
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

async function boot() {
  const bootUrl = window.__ATLAS_BOOT__ || './data/map.json';
  const response = await fetch(bootUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`无法载入地图数据（${response.status}）`);
  const doc = await response.json();
  window.__atlas = { ready: false, doc, map: null, overlay: null };
  applyTheme(doc.theme.tokens);
  document.documentElement.dataset.theme = doc.theme.name || 'neutral';
  renderText(doc);
  renderLegend(doc);

  if (doc.basemap?.mode === 'pmtiles') {
    const protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }

  const view = doc.spec.view;
  const map = new MapLibreMap({
    container: 'atlas-map',
    style: buildStyle(doc),
    center: view.center,
    zoom: view.zoom,
    minZoom: view.minZoom ?? 0,
    maxZoom: view.maxZoom ?? 22,
    pitch: view.pitch ?? 0,
    bearing: view.bearing ?? 0,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    antialias: true,
    fadeDuration: 0,
  });
  window.__atlas.map = map;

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

  addChoroplethLayers(map, doc);

  const bubbleLayers = availableSections(doc).filter((layer) => layer.recipe === 'bubble-cluster');
  let overlay = null;
  const controllers = [];
  if (bubbleLayers.length) {
    overlay = new MapLibreOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);
    window.__atlas.overlay = overlay;
    for (const layer of bubbleLayers) {
      controllers.push(createBubbleController(map, layer, doc.theme.tokens, null, labelsHost));
    }
    const updateBubbles = () => {
      const deckLayers = [];
      for (const controller of controllers) {
        controller.clusters = controller.computeClusters();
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
            getLineColor: hexToRgb(doc.theme.tokens.surface, 235),
            lineWidthMinPixels: 1.2,
            radiusMinPixels: 4,
            radiusMaxPixels: 96,
          })
        );
      }
      overlay.setProps({ layers: deckLayers });
      for (const controller of controllers) updateClusterLabels(controller, labelsHost, map);
    };
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        updateBubbles();
      });
    };
    map.on('move', schedule);
    map.on('zoom', schedule);
    map.on('resize', schedule);
    map.on('moveend', schedule);
    updateBubbles();
  }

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
