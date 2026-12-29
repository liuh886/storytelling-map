/*
 * Custom isobath parser, Marching Squares contour extractor & MapLibre
 * bold-line + along-line depth label overlay for Map Atlas bathymetry DEMs.
 *
 * Pure JS, zero dependencies. Works across Mercator, Equirectangular and
 * Equal-area (Gall-Peters) raster projections so extracted vector contours
 * stay aligned with the underlying bathymetry raster and coastline.
 */

import { DARK_STYLES } from '../core/shared.js';

export const MAX_CUSTOM_ISOBATHS = 10;
export const ISOBATH_PRESET_DEPTHS_M = Object.freeze([5, 10, 20, 50, 100, 200, 500, 1000]);
export const MAX_DEPTH_M = 5556;
const MAX_CHAIN_STEPS = 16384;
const MERCATOR_MAX_LAT = 85.051129;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GALL_PETERS_STD_COS = Math.cos(Math.PI / 4); // cos(45°)

/** Convert water depth in positive meters to normalized DEM channel u in [0, 1]. */
export function depthToNormalizedU(depthM) {
  if (!Number.isFinite(depthM) || depthM <= 0) return 0;
  return Math.sqrt(Math.min(depthM, MAX_DEPTH_M) / MAX_DEPTH_M);
}

/** Format a depth number cleanly for labels and pills (e.g. 5 -> "5 m", 12.5 -> "12.5 m"). */
export function formatDepthLabel(depthM) {
  const rounded = Math.round(Number(depthM) * 10) / 10;
  if (!Number.isFinite(rounded) || rounded <= 0) return '';
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
  return `${text} m`;
}

/**
 * Parse custom isobath depths from an array or delimited string (e.g. "5, 12.5, 30m, 200米").
 * Returns a sorted, deduplicated array of positive numbers rounded to 0.1 m (max 10 entries).
 */
export function parseCustomIsobaths(input) {
  if (input === null || input === undefined) return [];
  const rawTokens = Array.isArray(input)
    ? input.flatMap((v) => (typeof v === 'string' ? v.split(/[\s,;，、|/]+/) : [v]))
    : String(input).split(/[\s,;，、|/]+/);
  const seen = new Set();
  const out = [];
  for (const token of rawTokens) {
    if (token === null || token === undefined) continue;
    const cleaned = String(token).trim().replace(/(?:meters?|metres?|m|米)$/i, '').trim();
    if (!cleaned) continue;
    const value = Number(cleaned);
    if (!Number.isFinite(value) || value < 0.1 || value > 11000) continue;
    const rounded = Math.round(value * 10) / 10;
    if (seen.has(rounded)) continue;
    seen.add(rounded);
    out.push(rounded);
    if (out.length >= MAX_CUSTOM_ISOBATHS) break;
  }
  out.sort((a, b) => a - b);
  return out;
}

/** Serialize custom isobath depths to a compact URL query string value (e.g. "5,12.5,50"). */
export function formatCustomIsobathsParam(depths) {
  const parsed = parseCustomIsobaths(depths);
  return parsed.map((d) => (Number.isInteger(d) ? String(d) : d.toFixed(1).replace(/\.0$/, ''))).join(',');
}

/* ------------------------------------------- projection row-to-lat mapping */

function mercatorY(latDeg) {
  const clamped = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, latDeg));
  const rad = clamped * DEG2RAD;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

function mercatorLat(y) {
  return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * RAD2DEG;
}

function equalAreaY(latDeg) {
  return Math.sin(Math.max(-90, Math.min(90, latDeg)) * DEG2RAD) / GALL_PETERS_STD_COS;
}

function equalAreaLat(y) {
  const s = Math.max(-1, Math.min(1, y * GALL_PETERS_STD_COS));
  return Math.asin(s) * RAD2DEG;
}

function makeCoordProjector(bounds, width, height, projectionId = 'mercator') {
  const [west, rawSouth, east, rawNorth] = bounds;
  const south = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, rawSouth));
  const north = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, rawNorth));
  const lonSpan = east - west;
  const denomX = Math.max(1, width - 1);
  const denomY = Math.max(1, height - 1);

  if (projectionId === 'equirectangular') {
    const latSpan = north - south;
    return (gx, gy) => [
      Number((west + (gx / denomX) * lonSpan).toFixed(4)),
      Number((north - (gy / denomY) * latSpan).toFixed(4)),
    ];
  }
  if (projectionId === 'equal-area') {
    const yNorth = equalAreaY(north);
    const ySouth = equalAreaY(south);
    return (gx, gy) => [
      Number((west + (gx / denomX) * lonSpan).toFixed(4)),
      Number(equalAreaLat(yNorth - (gy / denomY) * (yNorth - ySouth)).toFixed(4)),
    ];
  }
  const yNorth = mercatorY(north);
  const ySouth = mercatorY(south);
  return (gx, gy) => [
    Number((west + (gx / denomX) * lonSpan).toFixed(4)),
    Number(mercatorLat(yNorth - (gy / denomY) * (yNorth - ySouth)).toFixed(4)),
  ];
}

/* ------------------------------------------- Marching Squares contour trace */

// Edge index per cell: 0=top (tl-tr), 1=right (tr-br), 2=bottom (bl-br), 3=left (tl-bl).
const MS_TABLE = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [[0, 3], [2, 1]],
  [[0, 2]],
  [[0, 3]],
  [[0, 3]],
  [[0, 2]],
  [[0, 1], [3, 2]],
  [[0, 1]],
  [[3, 1]],
  [[2, 1]],
  [[3, 2]],
  [],
];

function quantKey(x, y) {
  return `${Math.round(x * 16)},${Math.round(y * 16)}`;
}

function chainSegments(segments) {
  if (!segments.length) return [];
  const adj = new Map();
  const addEdge = (key, segIdx, end) => {
    let list = adj.get(key);
    if (!list) {
      list = [];
      adj.set(key, list);
    }
    list.push({ segIdx, end });
  };
  for (let i = 0; i < segments.length; i += 1) {
    const [a, b] = segments[i];
    addEdge(quantKey(a[0], a[1]), i, 0);
    addEdge(quantKey(b[0], b[1]), i, 1);
  }
  const used = new Uint8Array(segments.length);
  const lines = [];

  for (let i = 0; i < segments.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const tailLine = [segments[i][0], segments[i][1]];

    // Extend forward from tail.
    let guard = 0;
    while (guard < MAX_CHAIN_STEPS) {
      guard += 1;
      const tail = tailLine[tailLine.length - 1];
      const candidates = adj.get(quantKey(tail[0], tail[1]));
      let next = null;
      if (candidates) {
        for (const c of candidates) {
          if (!used[c.segIdx]) {
            next = c;
            break;
          }
        }
      }
      if (!next) break;
      used[next.segIdx] = 1;
      const seg = segments[next.segIdx];
      tailLine.push(next.end === 0 ? seg[1] : seg[0]);
    }

    // Extend backward from head using push() + reverse() to avoid O(N^2) unshift().
    const headBack = [];
    guard = 0;
    while (guard < MAX_CHAIN_STEPS) {
      guard += 1;
      const head = headBack.length ? headBack[headBack.length - 1] : tailLine[0];
      const candidates = adj.get(quantKey(head[0], head[1]));
      let prev = null;
      if (candidates) {
        for (const c of candidates) {
          if (!used[c.segIdx]) {
            prev = c;
            break;
          }
        }
      }
      if (!prev) break;
      used[prev.segIdx] = 1;
      const seg = segments[prev.segIdx];
      headBack.push(prev.end === 0 ? seg[1] : seg[0]);
    }

    const line = headBack.length ? headBack.reverse().concat(tailLine) : tailLine;
    if (line.length >= 3) lines.push(line);
  }
  return lines;
}

/**
 * Extract GeoJSON LineString features for each requested water depth (meters)
 * from a decoded single-channel bathymetry DEM (`{ width, height, packed }`).
 */
export function extractIsobathGeoJson(decoded, bounds, depthsM, projectionId = 'mercator') {
  const empty = { type: 'FeatureCollection', features: [] };
  if (!decoded || !decoded.packed || !Array.isArray(bounds) || bounds.length < 4) return empty;
  const depths = parseCustomIsobaths(depthsM);
  if (!depths.length) return empty;

  const { width, height, packed } = decoded;
  if (width < 4 || height < 4) return empty;

  // Cap Marching Squares grid to ~420 px on longest edge for <20ms responsiveness.
  const maxDim = Math.max(width, height);
  const stride = Math.max(1, Math.ceil(maxDim / 420));
  const gw = Math.floor((width - 1) / stride) + 1;
  const gh = Math.floor((height - 1) / stride) + 1;
  if (gw < 2 || gh < 2) return empty;

  const gridU = new Float32Array(gw * gh);
  const gridValid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    const sy = Math.min(height - 1, gy * stride);
    for (let gx = 0; gx < gw; gx += 1) {
      const sx = Math.min(width - 1, gx * stride);
      const o = (sy * width + sx) * 4;
      const idx = gy * gw + gx;
      if (packed[o + 2] >= 96) {
        gridValid[idx] = 1;
        gridU[idx] = packed[o] / 255;
      }
    }
  }

  const project = makeCoordProjector(bounds, width, height, projectionId);
  const features = [];

  for (const depthM of depths) {
    const level = depthToNormalizedU(depthM);
    if (level <= 0 || level >= 0.999) continue;
    const segments = [];

    for (let gy = 0; gy < gh - 1; gy += 1) {
      const row0 = gy * gw;
      const row1 = (gy + 1) * gw;
      for (let gx = 0; gx < gw - 1; gx += 1) {
        const iTL = row0 + gx;
        const iTR = iTL + 1;
        const iBL = row1 + gx;
        const iBR = iBL + 1;
        if (!gridValid[iTL] || !gridValid[iTR] || !gridValid[iBL] || !gridValid[iBR]) continue;

        const vTL = gridU[iTL];
        const vTR = gridU[iTR];
        const vBR = gridU[iBR];
        const vBL = gridU[iBL];

        const mask =
          (vTL >= level ? 8 : 0) |
          (vTR >= level ? 4 : 0) |
          (vBR >= level ? 2 : 0) |
          (vBL >= level ? 1 : 0);
        const pairs = MS_TABLE[mask];
        if (!pairs.length) continue;

        const interp = (a, b) => {
          const denom = b - a;
          if (Math.abs(denom) < 1e-6) return 0.5;
          return Math.max(0.02, Math.min(0.98, (level - a) / denom));
        };

        const edgePoint = (edge) => {
          if (edge === 0) return [gx + interp(vTL, vTR), gy];
          if (edge === 1) return [gx + 1, gy + interp(vTR, vBR)];
          if (edge === 2) return [gx + interp(vBL, vBR), gy + 1];
          return [gx, gy + interp(vTL, vBL)];
        };

        for (const [e0, e1] of pairs) {
          segments.push([edgePoint(e0), edgePoint(e1)]);
        }
      }
    }

    const chains = chainSegments(segments);
    const label = formatDepthLabel(depthM);
    for (const chain of chains) {
      const coords = [];
      for (let i = 0; i < chain.length; i += 1) {
        const [cx, cy] = chain[i];
        const pt = project(cx * stride, cy * stride);
        // Prevent dateline wrap-around artifacts across +/-180°.
        if (coords.length > 0 && Math.abs(pt[0] - coords[coords.length - 1][0]) > 180) {
          if (coords.length >= 3) {
            features.push({
              type: 'Feature',
              properties: { depth: depthM, label },
              geometry: { type: 'LineString', coordinates: coords.slice() },
            });
          }
          coords.length = 0;
        }
        coords.push(pt);
      }
      if (coords.length >= 3) {
        features.push({
          type: 'Feature',
          properties: { depth: depthM, label },
          geometry: { type: 'LineString', coordinates: coords },
        });
      }
    }
  }

  return { type: 'FeatureCollection', features };
}

/* ------------------------------------------- MapLibre vector+label overlay */

const SOURCE_ID = 'atlas-src-custom-isobaths';
const CASING_LAYER_ID = 'atlas-custom-isobath-casing';
const LINE_LAYER_ID = 'atlas-custom-isobath-line';
const LABEL_LAYER_ID = 'atlas-custom-isobath-label';

function overlayColors(styleId) {
  const dark = DARK_STYLES.has(styleId);
  return dark
    ? { line: '#fbbf24', casing: 'rgba(6, 17, 30, 0.72)', text: '#fef3c7', halo: 'rgba(6, 17, 30, 0.94)' }
    : { line: '#b45309', casing: 'rgba(255, 255, 255, 0.78)', text: '#7c2d12', halo: 'rgba(255, 255, 255, 0.95)' };
}

export function createIsobathOverlayController(map, opts = {}) {
  let styleId = opts.initialStyle || 'neutral';
  let projectionId = opts.initialProjection || 'mercator';
  let customDepths = parseCustomIsobaths(opts.initialDepths);
  let visible = opts.initialVisible !== false;
  let lastDecoded = null;
  let lastBounds = null;
  const getBeforeId = typeof opts.getBeforeId === 'function' ? opts.getBeforeId : () => undefined;

  function ensureLayers() {
    if (!map.getSource(SOURCE_ID)) {
      map.addSource(SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    }
    const colors = overlayColors(styleId);
    const vis = visible && customDepths.length > 0 ? 'visible' : 'none';
    const beforeId = getBeforeId();
    const effectiveBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;

    if (!map.getLayer(CASING_LAYER_ID)) {
      map.addLayer(
        {
          id: CASING_LAYER_ID,
          type: 'line',
          source: SOURCE_ID,
          layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': colors.casing,
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, 3.0, 7, 4.0, 12, 4.8],
            'line-opacity': 0.85,
          },
        },
        effectiveBefore
      );
    }
    if (!map.getLayer(LINE_LAYER_ID)) {
      map.addLayer(
        {
          id: LINE_LAYER_ID,
          type: 'line',
          source: SOURCE_ID,
          layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': colors.line,
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.5, 7, 2.2, 12, 2.8],
            'line-opacity': 0.96,
          },
        },
        effectiveBefore
      );
    }
    if (!map.getLayer(LABEL_LAYER_ID)) {
      map.addLayer(
        {
          id: LABEL_LAYER_ID,
          type: 'symbol',
          source: SOURCE_ID,
          layout: {
            visibility: vis,
            'symbol-placement': 'line',
            'symbol-spacing': 240,
            'text-field': ['get', 'label'],
            'text-size': 11.5,
            'text-keep-upright': true,
            'text-max-angle': 32,
            'text-padding': 4,
          },
          paint: {
            'text-color': colors.text,
            'text-halo-color': colors.halo,
            'text-halo-width': 1.8,
          },
        },
        effectiveBefore
      );
    }
  }

  function syncPaintAndVisibility() {
    if (!map.getSource(SOURCE_ID)) return;
    const colors = overlayColors(styleId);
    const vis = visible && customDepths.length > 0 ? 'visible' : 'none';
    for (const id of [CASING_LAYER_ID, LINE_LAYER_ID, LABEL_LAYER_ID]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    }
    if (map.getLayer(CASING_LAYER_ID)) map.setPaintProperty(CASING_LAYER_ID, 'line-color', colors.casing);
    if (map.getLayer(LINE_LAYER_ID)) map.setPaintProperty(LINE_LAYER_ID, 'line-color', colors.line);
    if (map.getLayer(LABEL_LAYER_ID)) {
      map.setPaintProperty(LABEL_LAYER_ID, 'text-color', colors.text);
      map.setPaintProperty(LABEL_LAYER_ID, 'text-halo-color', colors.halo);
    }
  }

  function rebuildData() {
    if (!customDepths.length) {
      const src = map.getSource(SOURCE_ID);
      if (src && typeof src.setData === 'function') {
        src.setData({ type: 'FeatureCollection', features: [] });
      }
      syncPaintAndVisibility();
      return;
    }
    ensureLayers();
    const src = map.getSource(SOURCE_ID);
    if (!src || typeof src.setData !== 'function') return;
    if (lastDecoded && lastBounds) {
      const fc = extractIsobathGeoJson(lastDecoded, lastBounds, customDepths, projectionId);
      src.setData(fc);
    }
    syncPaintAndVisibility();
  }

  return {
    setDemData(decoded, bounds) {
      lastDecoded = decoded || null;
      lastBounds = bounds || null;
      if (customDepths.length) rebuildData();
    },
    setDepths(depthsM) {
      customDepths = parseCustomIsobaths(depthsM);
      rebuildData();
      return [...customDepths];
    },
    getDepths: () => [...customDepths],
    setVisible(next) {
      visible = Boolean(next);
      syncPaintAndVisibility();
    },
    setStyle(nextStyleId) {
      styleId = nextStyleId || styleId;
      syncPaintAndVisibility();
    },
    setProjection(nextProjectionId) {
      projectionId = nextProjectionId || projectionId;
      if (customDepths.length && lastDecoded && lastBounds) rebuildData();
    },
    reposition() {
      const beforeId = getBeforeId();
      const effectiveBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
      for (const id of [CASING_LAYER_ID, LINE_LAYER_ID, LABEL_LAYER_ID]) {
        if (map.getLayer(id) && effectiveBefore) map.moveLayer(id, effectiveBefore);
      }
    },
    getLayerIds: () => [CASING_LAYER_ID, LINE_LAYER_ID, LABEL_LAYER_ID],
  };
}
