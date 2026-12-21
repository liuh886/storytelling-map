/* --------------------------------------------------------------- style */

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

export function ensureShapeImage(map, key, group) {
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

const TRANSPARENT_RASTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function addRasterLayer(map, layer, ctx, state) {
  const sourceId = `atlas-src-${layer.id}`;
  const coordinates = boundsCoordinates(layer.render.bounds);
  const url = new URL(projectionImageUrl(layer, state?.projection || 'mercator'), window.location.href).href;
  const deferred = layer.deferred === true;
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, {
      type: 'image',
      url: deferred ? TRANSPARENT_RASTER : url,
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
    ctx.rasterLayers.push({
      layer,
      sourceId,
      layerId,
      currentUrl: deferred ? null : url,
      deferred,
      loaded: !deferred,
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

export function createRasterLoader(map, ctx, getProjection) {
  const pending = new Map();
  const entryFor = (layer) => (ctx.rasterLayers || []).find((item) => item.layer === layer || item.layer.id === layer.id);

  async function load(entry) {
    const source = map.getSource(entry.sourceId);
    if (!source || typeof source.updateImage !== 'function') {
      throw new Error('Raster source unavailable: ' + entry.layer.id);
    }
    const targetUrl = new URL(projectionImageUrl(entry.layer, getProjection() || 'mercator'), window.location.href).href;
    const coordinates = boundsCoordinates(entry.layer.render.bounds);
    let loadError = null;
    const onError = (event) => {
      if (loadError) return;
      const message = String(event?.error?.message || event?.error || '');
      if (event?.sourceId === entry.sourceId || message.includes(targetUrl) || message.includes(entry.layer.id)) {
        loadError = event.error || new Error('Raster load failed: ' + entry.layer.id);
      }
    };
    map.on('error', onError);
    try {
      source.updateImage({ url: targetUrl, coordinates });
      const deadline = Date.now() + 30000;
      while (!source.loaded()) {
        if (loadError) throw loadError;
        if (Date.now() > deadline) throw new Error('Raster timeout: ' + entry.layer.id);
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      if (loadError) throw loadError;
      entry.currentUrl = targetUrl;
      entry.deferred = false;
      entry.loaded = true;
    } catch (error) {
      entry.currentUrl = null;
      entry.deferred = true;
      entry.loaded = false;
      throw error;
    } finally {
      map.off('error', onError);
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
    wait: () => Promise.allSettled([...pending.values()]).then(() => undefined),
    isDeferred: (layerId) => {
      const entry = (ctx.rasterLayers || []).find((item) => item.layer.id === layerId);
      return Boolean(entry && entry.deferred);
    },
  };
}

export function addChoroplethLayers(map, layer, ctx) {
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
