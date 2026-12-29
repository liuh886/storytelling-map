/* --------------------------------------------------------------- style */

import { isBathymetryLayer, createBathymetryController } from './bathymetry-lut.js';

export function buildStyle(doc, projection = 'mercator') {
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

const ICON_CACHE_LIMIT = 256;
const iconImageCache = new Map();
const warnedMissingVariants = new Set();
const MERCATOR_MAX_LAT = 85.051129;

function currentPixelRatio() {
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 2;
  return Math.min(Math.max(dpr, 2), 3);
}

export function iconSignature(group) {
  const size = Math.max(2, Number(group.sizePx) || 10);
  const strokeWidth = Math.max(0, Number(group.strokeWidth) || 0);
  const shape = group.shape || 'circle';
  const color = group.color || '#1f6f8a';
  const strokeColor = group.strokeColor || '#ffffff';
  return `${shape}|${color}|${strokeColor}|${strokeWidth}|${size}|${currentPixelRatio()}`;
}

export function ensureShapeImage(map, key, group) {
  if (map.hasImage(key)) return;
  const sig = iconSignature(group);
  let cached = iconImageCache.get(sig);
  if (!cached) {
    const size = Math.max(2, Number(group.sizePx) || 10);
    const strokeWidth = Math.max(0, Number(group.strokeWidth) || 0);
    const pixelRatio = currentPixelRatio();
    const pad = strokeWidth + 3;
    const cssSize = size + pad * 2;
    const pixelSize = Math.ceil(cssSize * pixelRatio);
    const scale = pixelSize / cssSize;
    const canvas = document.createElement('canvas');
    canvas.width = pixelSize;
    canvas.height = pixelSize;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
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
    if (iconImageCache.size >= ICON_CACHE_LIMIT) {
      const oldestKey = iconImageCache.keys().next().value;
      if (oldestKey !== undefined) iconImageCache.delete(oldestKey);
    }
    cached = { data: image, pixelRatio: scale };
    iconImageCache.set(sig, cached);
  }
  map.addImage(key, cached.data, { pixelRatio: cached.pixelRatio });
}

export function symbolOpacityExpression(layer, group) {
  const count = Array.isArray(layer?.data?.features) ? layer.data.features.length : 0;
  const baseOpacity = group.opacity ?? 1;
  if (count >= 500) {
    return ['interpolate', ['linear'], ['zoom'], 0, Number((baseOpacity * 0.86).toFixed(3)), 3, baseOpacity];
  }
  return baseOpacity;
}

export function choroplethFillColor(noDataColor) {
  return noDataColor
    ? ['case', ['==', ['get', '__atlas_class'], -1], noDataColor, ['get', '__atlas_color']]
    : ['get', '__atlas_color'];
}

/* ------------------------------------------------------------- layers */

export function addPolygonLayers(map, layer, ctx) {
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

export function addLineLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  (layer.render.groups || []).forEach((group, gi) => addGraticuleSafeLine(map, layer, ctx, sourceId, group, gi));
}

export function addSymbolLayers(map, layer, ctx) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  const featureCount = Array.isArray(layer?.data?.features) ? layer.data.features.length : 0;
  const iconSize = featureCount >= 500
    ? ['interpolate', ['linear'], ['zoom'], 0, 0.72, 2, 0.85, 5, 1.0, 9, 1.18]
    : 1;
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
        'icon-size': iconSize,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-anchor': 'center',
      },
      paint: { 'icon-opacity': symbolOpacityExpression(layer, group) },
    };
    if (filter) symbolLayer.filter = filter;
    map.addLayer(symbolLayer);
    ctx.addBinding(layer.id, layerId);
    ctx.addTooltip(layerId, layer);
  });
}

function rasterCoordinates(bounds, projectionId = 'mercator') {
  const [west, rawSouth, east, rawNorth] = bounds;
  const maxLat = projectionId === 'mercator' ? MERCATOR_MAX_LAT : 90;
  const south = Math.max(-maxLat, Math.min(maxLat, rawSouth));
  const north = Math.max(-maxLat, Math.min(maxLat, rawNorth));
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

function coordinatesKey(coordinates) {
  return coordinates.map(([lng, lat]) => `${lng},${lat}`).join('|');
}

function projectionImageUrl(layer, projectionId) {
  const variants = layer.render.projectionImages || {};
  if (projectionId && projectionId !== 'mercator' && projectionId !== 'globe' && !variants[projectionId]) {
    const warnKey = `${layer.id}:${projectionId}`;
    if (!warnedMissingVariants.has(warnKey)) {
      warnedMissingVariants.add(warnKey);
      console.warn(`[atlas] raster layer "${layer.id}" is missing projection variant "${projectionId}"; falling back to default image`);
    }
  }
  return variants[projectionId] || layer.render.image;
}

const TRANSPARENT_RASTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function resolveActiveStyle(ctx) {
  if (typeof ctx?.getStyle === 'function') {
    const style = ctx.getStyle();
    if (style) return style;
  }
  if (typeof window !== 'undefined' && typeof window.__atlas?.getStyle === 'function') {
    const style = window.__atlas.getStyle();
    if (style) return style;
  }
  if (typeof document !== 'undefined') {
    const style = document.documentElement?.dataset?.style || document.documentElement?.dataset?.theme;
    if (style) return style;
  }
  return 'ocean-dark';
}

function ensureBathymetryStyleObserver(ctx) {
  if (!ctx || ctx._bathyStyleObserver) return;
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined' || !document.documentElement) return;
  let lastStyle = document.documentElement.dataset?.style || document.documentElement.dataset?.theme || null;
  const observer = new MutationObserver(() => {
    const nextStyle = document.documentElement?.dataset?.style || document.documentElement?.dataset?.theme || null;
    if (!nextStyle || nextStyle === lastStyle) return;
    lastStyle = nextStyle;
    for (const controller of ctx.bathymetryControllers || []) {
      controller.setStyle(nextStyle);
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-style', 'data-theme'] });
  ctx._bathyStyleObserver = observer;
}

export function addRasterLayer(map, layer, ctx, state) {
  const sourceId = `atlas-src-${layer.id}`;
  const projectionId = state?.projection || 'mercator';
  const coordinates = rasterCoordinates(layer.render.bounds, projectionId);
  const url = new URL(projectionImageUrl(layer, projectionId), window.location.href).href;
  const deferred = layer.deferred === true;
  const isBathy = isBathymetryLayer(layer);
  if (!map.getSource(sourceId)) {
    if (isBathy) {
      // Omit url so MapLibre does not fetch/flash the raw DEM image before LUT colorization;
      // preserve source.options.url immediately afterward for projection checks & serialize().
      map.addSource(sourceId, { type: 'image', coordinates });
      const addedSource = map.getSource(sourceId);
      if (addedSource) {
        if (addedSource.options && typeof addedSource.options === 'object') addedSource.options.url = url;
        addedSource.url = url;
      }
    } else {
      map.addSource(sourceId, {
        type: 'image',
        url: deferred ? TRANSPARENT_RASTER : url,
        coordinates,
      });
    }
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
  let bathymetryController = null;
  if (isBathy) {
    const initialStyle = resolveActiveStyle(ctx);
    const initialCustomIsobaths = typeof ctx.getCustomIsobaths === 'function' ? ctx.getCustomIsobaths() : [];
    bathymetryController = createBathymetryController(map, layer, sourceId, initialStyle, {
      initialCustomIsobaths,
      onDecodedReady: (decoded, bounds, decodedUrl) => {
        if (typeof ctx.onBathymetryDecoded === 'function') {
          ctx.onBathymetryDecoded(layer.id, decoded, bounds, decodedUrl);
        }
      },
    });
    (ctx.bathymetryControllers ||= []).push(bathymetryController);
    ensureBathymetryStyleObserver(ctx);
    if (!deferred) {
      bathymetryController.refreshUrl(url, layer.render.bounds, coordinates).catch((error) => {
        console.warn(`[atlas] bathymetry load failed for ${layer.id}`, error);
      });
    }
  }
  if (Array.isArray(ctx.rasterLayers)) {
    ctx.rasterLayers.push({
      layer,
      sourceId,
      layerId,
      currentUrl: deferred ? null : url,
      lastCoordsKey: coordinatesKey(coordinates),
      deferred,
      loaded: !deferred,
      bathymetryController,
    });
  }
}

export function refreshRasterProjection(map, ctx, projectionId) {
  for (const entry of ctx.rasterLayers || []) {
    // Default-hidden rasters stay deferred until first shown; don't fetch them
    // merely because the user switches projection while they are hidden.
    if (entry.deferred) continue;
    const source = map.getSource(entry.sourceId);
    if (!source) continue;
    const targetUrl = new URL(projectionImageUrl(entry.layer, projectionId), window.location.href).href;
    const coordinates = rasterCoordinates(entry.layer.render.bounds, projectionId);
    const nextCoordsKey = coordinatesKey(coordinates);
    try {
      if (entry.bathymetryController) {
        if (entry.currentUrl !== targetUrl || nextCoordsKey !== entry.lastCoordsKey) {
          entry.currentUrl = targetUrl;
          entry.lastCoordsKey = nextCoordsKey;
          entry.bathymetryController.refreshUrl(targetUrl, entry.layer.render.bounds, coordinates).catch((error) => {
            console.warn(`[atlas] bathymetry projection update failed for ${entry.layer.id}`, error);
          });
        }
      } else if (entry.currentUrl !== targetUrl) {
        entry.currentUrl = targetUrl;
        entry.lastCoordsKey = nextCoordsKey;
        if (typeof source.updateImage === 'function') {
          source.updateImage({ url: targetUrl, coordinates });
        } else if (typeof source.setCoordinates === 'function') {
          source.setCoordinates(coordinates);
        }
      } else if (nextCoordsKey !== entry.lastCoordsKey && typeof source.setCoordinates === 'function') {
        entry.lastCoordsKey = nextCoordsKey;
        source.setCoordinates(coordinates);
      }
    } catch (error) {
      console.warn(`[atlas] raster projection update failed for ${entry.layer.id}`, error);
    }
  }
}

export function createRasterLoader(map, ctx, getProjection) {
  const pending = new Map();
  const entryFor = (layer) => (ctx.rasterLayers || []).find((item) => item.layer === layer || item.layer.id === layer.id);

  async function load(entry) {
    const source = map.getSource(entry.sourceId);
    if (!source || typeof source.updateImage !== 'function') {
      throw new Error('Raster source unavailable: ' + entry.layer.id);
    }
    const projectionId = getProjection() || 'mercator';
    const targetUrl = new URL(projectionImageUrl(entry.layer, projectionId), window.location.href).href;
    const coordinates = rasterCoordinates(entry.layer.render.bounds, projectionId);
    const nextCoordsKey = coordinatesKey(coordinates);
    try {
      if (entry.bathymetryController) {
        await entry.bathymetryController.refreshUrl(targetUrl, entry.layer.render.bounds, coordinates);
        entry.currentUrl = targetUrl;
        entry.lastCoordsKey = nextCoordsKey;
        entry.deferred = false;
        entry.loaded = true;
        return;
      }
      await new Promise((resolve, reject) => {
        let done = false;
        const finish = (err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          map.off('sourcedata', check);
          map.off('idle', check);
          map.off('error', onError);
          if (err) reject(err);
          else resolve();
        };
        const check = () => {
          if (source.loaded()) finish();
        };
        const onError = (event) => {
          const message = String(event?.error?.message || event?.error || '');
          if (event?.sourceId === entry.sourceId || message.includes(targetUrl) || message.includes(entry.layer.id)) {
            finish(event.error || new Error('Raster load failed: ' + entry.layer.id));
          }
        };
        const timer = setTimeout(() => {
          if (source.loaded()) finish();
          else finish(new Error('Raster timeout: ' + entry.layer.id));
        }, 30000);
        map.on('sourcedata', check);
        map.on('idle', check);
        map.on('error', onError);
        try {
          source.updateImage({ url: targetUrl, coordinates });
        } catch (error) {
          finish(error);
        }
      });
      entry.currentUrl = targetUrl;
      entry.lastCoordsKey = nextCoordsKey;
      entry.deferred = false;
      entry.loaded = true;
    } catch (error) {
      entry.currentUrl = null;
      entry.deferred = true;
      entry.loaded = false;
      throw error;
    }
  }

  function ensure(layer) {
    const entry = entryFor(layer);
    if (!entry) return Promise.resolve();
    if (entry.loaded && !entry.deferred) return Promise.resolve();
    if (!pending.has(entry.layer.id)) {
      const task = load(entry).finally(() => pending.delete(entry.layer.id));
      pending.set(entry.layer.id, task);
    }
    return pending.get(entry.layer.id);
  }

  return {
    ensure,
    wait: () => {
      const liveStyle = resolveActiveStyle(ctx);
      const bathyTasks = [];
      for (const entry of ctx.rasterLayers || []) {
        if (entry.bathymetryController && !entry.deferred) {
          entry.bathymetryController.setStyle(liveStyle);
          bathyTasks.push(entry.bathymetryController.whenReady());
        }
      }
      return Promise.allSettled([...pending.values(), ...bathyTasks]).then(() => undefined);
    },
    isDeferred: (layerId) => {
      const entry = (ctx.rasterLayers || []).find((item) => item.layer.id === layerId);
      return Boolean(entry && entry.deferred);
    },
  };
}

export function addChoroplethLayers(map, layer, ctx, state) {
  const sourceId = `atlas-src-${layer.id}`;
  if (!map.getSource(sourceId)) map.addSource(sourceId, { type: 'geojson', data: layer.data });
  const fillId = `atlas-fill-${layer.id}`;
  const outlineId = `atlas-outline-${layer.id}`;
  const activeStyle = state?.style;
  const noDataColor =
    (activeStyle && layer.styleVariants?.[activeStyle]?.noDataColor) ||
    layer.layerLegend?.noDataColor ||
    null;
  map.addLayer({
    id: fillId,
    type: 'fill',
    source: sourceId,
    paint: {
      'fill-color': choroplethFillColor(noDataColor),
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
