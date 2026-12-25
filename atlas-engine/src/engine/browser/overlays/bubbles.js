import { isVisibleOnGlobe } from '../projections.js';

/* ------------------------------------------------------------ bubble */

function formatClusterCount(count, locale) {
  return locale === 'en' ? `${count} items` : `${count} 项`;
}

function clusterOptionsOf(layer) {
  const cfg = layer?.render?.cluster || {};
  const enabled = Boolean(cfg.enabled);
  const radius = Math.max(1, Number(cfg.radius) || 46);
  const rawMaxZoom = Number(cfg.maxZoom);
  const maxZoom = Number.isFinite(rawMaxZoom) ? Math.max(0, Math.round(rawMaxZoom)) : 6;
  return { enabled, radius, maxZoom };
}

function buildBubbleFeatureCollection(layer, tokens = {}) {
  const points = layer?.data?.points || [];
  const defaultColor = layer?.render?.color || tokens.accent || '#0f6f7a';
  const features = points.map((point, index) => {
    const props = point.properties || {};
    const numValue = Number(point.value);
    return {
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: point.position },
      properties: {
        ...props,
        radiusPx: Number(point.radiusPx) || 6,
        color: layer?.render?.color || point.color || defaultColor,
        __atlas_value: Number.isFinite(numValue) ? numValue : 0,
        name: props.name || point.label || '',
        name_en: props.name_en || point.label || '',
        label: point.label || '',
        layerId: layer.id,
      },
    };
  });
  return { type: 'FeatureCollection', features };
}

function bubblePaintFor(layer, tokens = {}) {
  const opacity = layer?.render?.opacity ?? 0.82;
  const clusterOpacity = Math.min(1, Number((opacity * (280 / 255)).toFixed(3)));
  const accent = tokens.accent || '#0f6f7a';
  const singleColor = layer?.render?.color || ['coalesce', ['get', 'color'], accent];
  const strokeColor = tokens.surface || '#ffffff';
  return {
    circleRadius: [
      'case',
      ['has', 'point_count'],
      ['min', 64, ['+', 12, ['*', 12, ['sqrt', ['get', 'point_count']]]]],
      ['coalesce', ['get', 'radiusPx'], 6],
    ],
    circleColor: ['case', ['has', 'point_count'], accent, singleColor],
    circleOpacity: ['case', ['has', 'point_count'], clusterOpacity, opacity],
    circleStrokeColor: strokeColor,
  };
}

export function createBubbleController(map, layer, getTokens, getLocale = () => 'zh') {
  const sourceId = `atlas-src-bubble-${layer.id}`;
  const layerId = `atlas-bubble-${layer.id}`;
  const clusterConfig = clusterOptionsOf(layer);
  const labelElements = new Map();

  function updateStyle() {
    if (!map.getLayer(layerId)) return;
    const tokens = (typeof getTokens === 'function' ? getTokens() : {}) || {};
    const paint = bubblePaintFor(layer, tokens);
    map.setPaintProperty(layerId, 'circle-radius', paint.circleRadius);
    map.setPaintProperty(layerId, 'circle-color', paint.circleColor);
    map.setPaintProperty(layerId, 'circle-opacity', paint.circleOpacity);
    map.setPaintProperty(layerId, 'circle-stroke-color', paint.circleStrokeColor);
  }

  return {
    layer,
    sourceId,
    layerId,
    opacity: layer?.render?.opacity ?? 0.82,
    labelElements,
    clusters: [],
    isClusterEnabled: () => clusterConfig.enabled,
    isClusterActive: () => Boolean(clusterConfig.enabled && map.getZoom() <= clusterConfig.maxZoom),
    getLocale: () => (typeof getLocale === 'function' ? getLocale() : 'zh'),
    updateStyle,
    invalidate() {
      updateStyle();
    },
    needsUpload() {
      return false;
    },
  };
}

export function addBubbleLayers(map, layer, ctx) {
  const sourceId = `atlas-src-bubble-${layer.id}`;
  const layerId = `atlas-bubble-${layer.id}`;
  const tokens = (typeof ctx?.getTokens === 'function' ? ctx.getTokens() : {}) || {};
  const clusterConfig = clusterOptionsOf(layer);
  const sourceOptions = {
    type: 'geojson',
    data: buildBubbleFeatureCollection(layer, tokens),
  };
  if (clusterConfig.enabled) {
    sourceOptions.cluster = true;
    sourceOptions.clusterRadius = clusterConfig.radius;
    sourceOptions.clusterMaxZoom = clusterConfig.maxZoom;
    sourceOptions.clusterProperties = {
      valueSum: ['+', ['coalesce', ['get', '__atlas_value'], 0]],
    };
  }
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, sourceOptions);
  }
  const paint = bubblePaintFor(layer, tokens);
  map.addLayer({
    id: layerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': paint.circleRadius,
      'circle-color': paint.circleColor,
      'circle-opacity': paint.circleOpacity,
      'circle-stroke-color': paint.circleStrokeColor,
      'circle-stroke-width': 1.2,
      'circle-stroke-opacity': 0.9,
      'circle-pitch-alignment': 'viewport',
    },
  });
  ctx.addBinding(layer.id, layerId);
  ctx.addTooltip(layerId, layer);
}

export function updateClusterLabels(controller, labelsHost, map, visible, locale = 'zh') {
  const existing = controller.labelElements;
  const clearAll = () => {
    if (existing.size) {
      for (const [, el] of existing) el.remove();
      existing.clear();
    }
  };
  if (!visible || !labelsHost || !controller.isClusterEnabled?.()) {
    clearAll();
    return;
  }
  const layerId = controller.layerId || `atlas-bubble-${controller.layer.id}`;
  if (!map.getLayer(layerId)) {
    clearAll();
    return;
  }
  let features = [];
  try {
    features = map.queryRenderedFeatures({ layers: [layerId], filter: ['has', 'point_count'] });
  } catch {
    features = [];
  }
  const nextIds = new Set();
  const seenClusters = new Set();
  for (let i = 0; i < features.length; i += 1) {
    const feature = features[i];
    const props = feature?.properties || {};
    const count = Number(props.point_count);
    if (!Number.isFinite(count) || count <= 1) continue;
    const coords = feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const [lng, lat] = coords;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const clusterKey = props.cluster_id !== undefined
      ? `c-${props.cluster_id}`
      : `p-${lng.toFixed(4)}-${lat.toFixed(4)}-${count}`;
    if (seenClusters.has(clusterKey)) continue;
    seenClusters.add(clusterKey);
    if (!isVisibleOnGlobe(map, lng, lat)) continue;
    const screen = map.project([lng, lat]);
    if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue;
    const id = `${controller.layer.id}-${clusterKey}`;
    nextIds.add(id);
    let el = existing.get(id);
    if (!el) {
      el = document.createElement('span');
      el.className = 'atlas-cluster-label';
      el.style.left = '0';
      el.style.top = '0';
      labelsHost.appendChild(el);
      existing.set(id, el);
    }
    const text = String(count);
    if (el.textContent !== text) el.textContent = text;
    const label = formatClusterCount(count, locale);
    if (el.getAttribute('aria-label') !== label) {
      el.setAttribute('aria-label', label);
      el.setAttribute('title', label);
    }
    el.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }
  for (const [id, el] of existing) {
    if (!nextIds.has(id)) {
      el.remove();
      existing.delete(id);
    }
  }
}
