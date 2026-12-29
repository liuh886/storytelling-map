/*
 * Runtime user polygon loader & overlay manager for Map Atlas.
 *
 * Pure client-side (zero server upload, zero external dependencies).
 * Accepts:
 *   1. GeoJSON (.geojson / .json): FeatureCollection, Feature, Polygon, MultiPolygon
 *      (and gracefully preserves mixed LineString/Point features if present)
 *   2. KML (.kml): <Placemark> / <Polygon> / <outerBoundaryIs> / <innerBoundaryIs>
 *   3. WKT (.wkt / pasted text): POLYGON((...)), MULTIPOLYGON(((...)))
 *   4. Plain coordinate lists (pasted text): "lon, lat" per line (auto-closes ring)
 */

import { DARK_STYLES } from '../core/shared.js';

const EARTH_RADIUS_KM = 6371.0088;
const DEG2RAD = Math.PI / 180;

export const USER_POLYGON_PALETTE = Object.freeze([
  '#d97706',
  '#0f766e',
  '#dc2626',
  '#7c3aed',
  '#2563eb',
  '#059669',
]);

/* ----------------------------------------------------- geometry utilities */

function closeRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  const clean = [];
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) continue;
    clean.push([lon, lat]);
  }
  if (clean.length < 3) return null;
  const first = clean[0];
  const last = clean[clean.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    clean.push([first[0], first[1]]);
  }
  return clean.length >= 4 ? clean : null;
}

/** Spherical excess ring area in km² (Chamberlain & Duquette 2007). */
function ringAreaKm2(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return 0;
  let total = 0;
  const len = ring.length;
  for (let i = 0; i < len - 1; i += 1) {
    const p1 = ring[i];
    const p2 = ring[i + 1];
    let dLon = p2[0] - p1[0];
    if (dLon > 180) dLon -= 360;
    else if (dLon < -180) dLon += 360;
    total += dLon * DEG2RAD * (2 + Math.sin(p1[1] * DEG2RAD) + Math.sin(p2[1] * DEG2RAD));
  }
  return Math.abs((total * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
}

function polygonAreaKm2(coords) {
  if (!Array.isArray(coords) || !coords.length) return 0;
  let area = ringAreaKm2(coords[0]);
  for (let i = 1; i < coords.length; i += 1) {
    area = Math.max(0, area - ringAreaKm2(coords[i]));
  }
  return area;
}

export function computeFeatureAreaKm2(feature) {
  const geom = feature?.geometry;
  if (!geom) return 0;
  if (geom.type === 'Polygon') return polygonAreaKm2(geom.coordinates);
  if (geom.type === 'MultiPolygon') {
    return (geom.coordinates || []).reduce((sum, poly) => sum + polygonAreaKm2(poly), 0);
  }
  return 0;
}

export function computeGeoJsonAreaKm2(fc) {
  if (!fc || !Array.isArray(fc.features)) return 0;
  return fc.features.reduce((sum, f) => sum + computeFeatureAreaKm2(f), 0);
}

export function computeGeoJsonBounds(fc) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = (coords) => {
    if (!Array.isArray(coords)) return;
    if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      const [lon, lat] = coords;
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
      return;
    }
    for (const child of coords) visit(child);
  };
  for (const f of fc?.features || []) {
    if (f?.geometry?.coordinates) visit(f.geometry.coordinates);
  }
  if (!Number.isFinite(west)) return null;
  return [west, south, east, north];
}

/* ----------------------------------------------------- multi-format parser */

function normalizeGeometry(geom) {
  if (!geom || typeof geom !== 'object') return null;
  if (geom.type === 'Polygon') {
    const rings = (geom.coordinates || []).map(closeRing).filter(Boolean);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (geom.type === 'MultiPolygon') {
    const polys = (geom.coordinates || [])
      .map((poly) => (poly || []).map(closeRing).filter(Boolean))
      .filter((rings) => rings.length > 0);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  if (geom.type === 'LineString' || geom.type === 'MultiLineString' || geom.type === 'Point' || geom.type === 'MultiPoint') {
    return geom;
  }
  return null;
}

function normalizeGeoJsonObject(obj, fallbackName) {
  if (!obj || typeof obj !== 'object') return null;
  const features = [];
  const pushFeature = (geom, props = {}, idx = 0) => {
    const norm = normalizeGeometry(geom);
    if (!norm) return;
    const cleanProps = props && typeof props === 'object' ? { ...props } : {};
    if (!cleanProps.name && !cleanProps.title && fallbackName) {
      cleanProps.name = idx === 0 ? fallbackName : `${fallbackName} #${idx + 1}`;
    }
    features.push({ type: 'Feature', properties: cleanProps, geometry: norm });
  };

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    obj.features.forEach((f, idx) => {
      if (f?.geometry?.type === 'GeometryCollection') {
        (f.geometry.geometries || []).forEach((g) => pushFeature(g, f.properties, idx));
      } else {
        pushFeature(f?.geometry, f?.properties, idx);
      }
    });
  } else if (obj.type === 'Feature') {
    pushFeature(obj.geometry, obj.properties, 0);
  } else if (obj.type === 'GeometryCollection' && Array.isArray(obj.geometries)) {
    obj.geometries.forEach((g, idx) => pushFeature(g, {}, idx));
  } else if (obj.type && obj.coordinates) {
    pushFeature(obj, {}, 0);
  }
  return features.length ? { type: 'FeatureCollection', features } : null;
}

function parseKmlCoordString(text) {
  const pts = [];
  for (const token of String(text || '').trim().split(/\s+/)) {
    if (!token) continue;
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat)) pts.push([lon, lat]);
  }
  return closeRing(pts);
}

function extractTagBlocks(xml, tagName) {
  const lower = xml.toLowerCase();
  const openToken = `<${tagName.toLowerCase()}`;
  const closeToken = `</${tagName.toLowerCase()}>`;
  const blocks = [];
  let cursor = 0;
  while (cursor < lower.length) {
    const start = lower.indexOf(openToken, cursor);
    if (start < 0) break;
    const afterName = lower[start + openToken.length];
    if (afterName && afterName !== '>' && !/\s/.test(afterName) && afterName !== '/') {
      cursor = start + openToken.length;
      continue;
    }
    const openEnd = lower.indexOf('>', start + openToken.length);
    if (openEnd < 0) break;
    if (lower[openEnd - 1] === '/') {
      cursor = openEnd + 1;
      continue;
    }
    const closeStart = lower.indexOf(closeToken, openEnd + 1);
    if (closeStart < 0) break;
    blocks.push(xml.slice(openEnd + 1, closeStart));
    cursor = closeStart + closeToken.length;
  }
  return blocks;
}

function parseKml(text, fallbackName) {
  const features = [];
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const placemarks = Array.from(doc.getElementsByTagName('Placemark'));
    const targets = placemarks.length ? placemarks : [doc];
    targets.forEach((node, idx) => {
      const nameEl = node.getElementsByTagName?.('name')?.[0];
      const name = nameEl?.textContent?.trim() || (idx === 0 ? fallbackName : `${fallbackName} #${idx + 1}`);
      const polygons = Array.from(node.getElementsByTagName('Polygon'));
      for (const poly of polygons) {
        const outerEl = poly.getElementsByTagName('outerBoundaryIs')[0];
        const outerCoordsEl = outerEl?.getElementsByTagName('coordinates')?.[0];
        const outer = parseKmlCoordString(outerCoordsEl?.textContent || '');
        if (!outer) continue;
        const rings = [outer];
        for (const innerEl of Array.from(poly.getElementsByTagName('innerBoundaryIs'))) {
          const innerCoordsEl = innerEl.getElementsByTagName('coordinates')[0];
          const inner = parseKmlCoordString(innerCoordsEl?.textContent || '');
          if (inner) rings.push(inner);
        }
        features.push({
          type: 'Feature',
          properties: { name },
          geometry: { type: 'Polygon', coordinates: rings },
        });
      }
    });
  } else {
    // Linear tag-scanning fallback for Node unit tests without DOMParser (avoids regex ReDoS).
    const pmBlocks = extractTagBlocks(text, 'Placemark');
    const blocks = pmBlocks.length ? pmBlocks : [text];
    blocks.forEach((block, idx) => {
      const nameBlocks = extractTagBlocks(block, 'name');
      const name = nameBlocks.length ? nameBlocks[0].trim() : (idx === 0 ? fallbackName : `${fallbackName} #${idx + 1}`);
      for (const polyBlock of extractTagBlocks(block, 'Polygon')) {
        const outerBlocks = extractTagBlocks(polyBlock, 'outerBoundaryIs');
        if (!outerBlocks.length) continue;
        const outerCoords = extractTagBlocks(outerBlocks[0], 'coordinates');
        if (!outerCoords.length) continue;
        const outer = parseKmlCoordString(outerCoords[0]);
        if (!outer) continue;
        const rings = [outer];
        for (const innerBlock of extractTagBlocks(polyBlock, 'innerBoundaryIs')) {
          const innerCoords = extractTagBlocks(innerBlock, 'coordinates');
          if (!innerCoords.length) continue;
          const inner = parseKmlCoordString(innerCoords[0]);
          if (inner) rings.push(inner);
        }
        features.push({
          type: 'Feature',
          properties: { name },
          geometry: { type: 'Polygon', coordinates: rings },
        });
      }
    });
  }
  return features.length ? { type: 'FeatureCollection', features } : null;
}

function parseWktRing(ringText) {
  const pts = [];
  for (const pair of ringText.split(',')) {
    const nums = pair.trim().split(/\s+/).map(Number);
    if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
      pts.push([nums[0], nums[1]]);
    }
  }
  return closeRing(pts);
}

function parseWkt(text, fallbackName) {
  const cleaned = String(text || '').trim().replace(/^SRID=\d+;/i, '').trim();
  const polyMatch = cleaned.match(/^POLYGON\s*(?:Z|M|ZM)?\s*\(\(([\s\S]+)\)\)$/i);
  if (polyMatch) {
    const ringStrings = polyMatch[1].split(/\)\s*,\s*\(/);
    const rings = ringStrings.map(parseWktRing).filter(Boolean);
    if (!rings.length) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: fallbackName || 'Polygon' },
          geometry: { type: 'Polygon', coordinates: rings },
        },
      ],
    };
  }
  const multiMatch = cleaned.match(/^MULTIPOLYGON\s*(?:Z|M|ZM)?\s*\(\(\(([\s\S]+)\)\)\)$/i);
  if (multiMatch) {
    const polyBlocks = multiMatch[1].split(/\)\)\s*,\s*\(\(/);
    const polys = polyBlocks
      .map((block) => block.split(/\)\s*,\s*\(/).map(parseWktRing).filter(Boolean))
      .filter((rings) => rings.length > 0);
    if (!polys.length) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: fallbackName || 'MultiPolygon' },
          geometry: { type: 'MultiPolygon', coordinates: polys },
        },
      ],
    };
  }
  return null;
}

function parseCoordinateLines(text, fallbackName) {
  const lines = String(text || '').split(/\r?\n/);
  const pts = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const nums = line
      .replace(/[[\]()]/g, ' ')
      .split(/[\s,;，\t]+/)
      .filter(Boolean)
      .map(Number);
    if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
      pts.push([nums[0], nums[1]]);
    }
  }
  const ring = closeRing(pts);
  if (!ring) return null;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: fallbackName || 'Custom Polygon' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      },
    ],
  };
}

/**
 * Parse a GeoJSON object/string, KML string, WKT string, or coordinate list
 * into a validated GeoJSON FeatureCollection with computed area & bounds.
 */
export function parseUserPolygonInput(input, fallbackName = 'Polygon') {
  if (!input) return null;
  let fc = null;
  let format = 'geojson';

  if (typeof input === 'object') {
    fc = normalizeGeoJsonObject(input, fallbackName);
  } else {
    const text = String(input).trim();
    if (!text) return null;
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && parsed.length >= 3 && Array.isArray(parsed[0])) {
          const ring = closeRing(parsed);
          if (ring) {
            fc = {
              type: 'FeatureCollection',
              features: [{ type: 'Feature', properties: { name: fallbackName }, geometry: { type: 'Polygon', coordinates: [ring] } }],
            };
          }
        } else {
          fc = normalizeGeoJsonObject(parsed, fallbackName);
        }
      } catch {
        fc = null;
      }
    }
    if (!fc && /<kml\b|<Placemark\b|<Polygon\b/i.test(text)) {
      fc = parseKml(text, fallbackName);
      format = 'kml';
    }
    if (!fc && /^(?:SRID=\d+;)?\s*(?:MULTI)?POLYGON\b/i.test(text)) {
      fc = parseWkt(text, fallbackName);
      format = 'wkt';
    }
    if (!fc) {
      fc = parseCoordinateLines(text, fallbackName);
      format = 'coords';
    }
  }

  if (!fc || !fc.features.length) return null;
  if (fc.features.length > MAX_IMPORT_FEATURES || countGeoJsonVertices(fc) > MAX_IMPORT_VERTICES) {
    return null;
  }

  // Enrich cloned features with computed area so caller inputs are never mutated.
  let polygonCount = 0;
  const enrichedFeatures = fc.features.map((f) => {
    const areaKm2 = computeFeatureAreaKm2(f);
    if (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') polygonCount += 1;
    return {
      ...f,
      properties: { ...(f.properties || {}), __areaKm2: Math.round(areaKm2 * 10) / 10 },
    };
  });
  const enrichedFc = { type: 'FeatureCollection', features: enrichedFeatures };

  return {
    data: enrichedFc,
    format,
    featureCount: enrichedFc.features.length,
    polygonCount,
    areaKm2: computeGeoJsonAreaKm2(enrichedFc),
    bounds: computeGeoJsonBounds(enrichedFc),
  };
}

export function formatAreaKm2(areaKm2, locale = 'zh') {
  if (!Number.isFinite(areaKm2) || areaKm2 <= 0) return '';
  const fmt = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    maximumFractionDigits: areaKm2 >= 100 ? 0 : 1,
  });
  return `${fmt.format(areaKm2)} km²`;
}

const SAFE_COLOR_RE = /^(?:#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$/i;

function sanitizeColor(value, fallback) {
  const s = String(value || '').trim();
  return SAFE_COLOR_RE.test(s) ? s : fallback;
}

const MAX_IMPORT_FEATURES = 5000;
const MAX_IMPORT_VERTICES = 200000;

function countGeoJsonVertices(fc) {
  let count = 0;
  const walk = (coords) => {
    if (!Array.isArray(coords)) return;
    if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      count += 1;
      return;
    }
    for (const child of coords) {
      walk(child);
      if (count > MAX_IMPORT_VERTICES) return;
    }
  };
  for (const f of fc?.features || []) {
    if (f?.geometry?.coordinates) walk(f.geometry.coordinates);
    if (count > MAX_IMPORT_VERTICES) return count;
  }
  return count;
}

export function createUserPolygonsController(map, opts = {}) {
  const entries = [];
  let seq = 0;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  const getLocale = typeof opts.getLocale === 'function' ? opts.getLocale : () => 'zh';
  const getStyle = typeof opts.getStyle === 'function' ? opts.getStyle : () => 'neutral';

  // Lightweight dedicated hover tooltip for user-imported polygons.
  let tipEl = null;
  function ensureTip() {
    if (tipEl && tipEl.isConnected) return tipEl;
    tipEl = document.createElement('div');
    tipEl.className = 'atlas-tooltip atlas-user-poly-tooltip';
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
    return tipEl;
  }

  function hideTip() {
    if (tipEl) tipEl.hidden = true;
  }

  function showTip(feature, point, layerName) {
    const el = ensureTip();
    const props = feature?.properties || {};
    const title = props.name || props.title || props.Name || layerName;
    const area = Number(props.__areaKm2);
    const locale = getLocale();
    const lines = [];
    if (Number.isFinite(area) && area > 0) {
      lines.push(`${locale === 'en' ? 'Area' : '面积'}：${formatAreaKm2(area, locale)}`);
    }
    const skip = new Set(['name', 'title', 'Name', '__areaKm2']);
    let extraCount = 0;
    for (const [k, v] of Object.entries(props)) {
      if (skip.has(k) || v === null || v === undefined || v === '' || typeof v === 'object') continue;
      lines.push(`${k}：${String(v).slice(0, 60)}`);
      extraCount += 1;
      if (extraCount >= 4) break;
    }
    el.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = String(title);
    el.appendChild(strong);
    for (const line of lines) {
      const div = document.createElement('div');
      div.textContent = line;
      el.appendChild(div);
    }
    const rect = map.getContainer().getBoundingClientRect();
    const left = Math.min(window.innerWidth - 280, rect.left + point.x + 14);
    const top = Math.min(window.innerHeight - 120, rect.top + point.y + 14);
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, top)}px`;
    el.hidden = false;
  }

  function labelColors() {
    const dark = DARK_STYLES.has(getStyle());
    return dark
      ? { text: '#f8fafc', halo: 'rgba(6, 17, 30, 0.92)' }
      : { text: '#1b2430', halo: 'rgba(255, 255, 255, 0.94)' };
  }

  function addEntry(input, options = {}) {
    const fallbackName = options.name || (getLocale() === 'en' ? `Polygon ${seq + 1}` : `自定义多边形 ${seq + 1}`);
    const parsed = parseUserPolygonInput(input, fallbackName);
    if (!parsed) return null;

    seq += 1;
    const id = `user-poly-${seq}`;
    const defaultColor = USER_POLYGON_PALETTE[(seq - 1) % USER_POLYGON_PALETTE.length];
    const color = sanitizeColor(options.color, defaultColor);
    const fillOpacity = Number.isFinite(options.fillOpacity)
      ? Math.max(0, Math.min(1, options.fillOpacity))
      : 0.24;
    const sourceId = `atlas-src-${id}`;
    const fillId = `atlas-fill-${id}`;
    const lineId = `atlas-outline-${id}`;
    const labelId = `atlas-label-${id}`;
    const lc = labelColors();

    try {
      map.addSource(sourceId, { type: 'geojson', data: parsed.data });
      map.addLayer({
        id: fillId,
        type: 'fill',
        source: sourceId,
        filter: ['any', ['==', ['geometry-type'], 'Polygon'], ['==', ['geometry-type'], 'MultiPolygon']],
        paint: {
          'fill-color': color,
          'fill-opacity': fillOpacity,
        },
      });
      map.addLayer({
        id: lineId,
        type: 'line',
        source: sourceId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': color,
          'line-width': 2.1,
          'line-opacity': 0.95,
        },
      });
      map.addLayer({
        id: labelId,
        type: 'symbol',
        source: sourceId,
        layout: {
          'text-field': ['coalesce', ['get', 'name'], ['get', 'title'], ''],
          'text-size': 11.5,
          'text-max-width': 12,
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': lc.text,
          'text-halo-color': lc.halo,
          'text-halo-width': 1.6,
        },
      });
    } catch (err) {
      for (const mlId of [labelId, lineId, fillId]) {
        try { if (map.getLayer(mlId)) map.removeLayer(mlId); } catch {}
      }
      try { if (map.getSource(sourceId)) map.removeSource(sourceId); } catch {}
      console.warn('[atlas] failed to add user polygon layers:', err);
      return null;
    }

    const onMove = (e) => {
      if (e?.features?.[0]) {
        map.getCanvas().style.cursor = 'pointer';
        showTip(e.features[0], e.point, entry.name);
      }
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
      hideTip();
    };
    map.on('mousemove', fillId, onMove);
    map.on('mouseleave', fillId, onLeave);

    const entry = {
      id,
      name: String(fallbackName).replace(/\.(geojson|json|kml|wkt|txt)$/i, ''),
      color,
      fillOpacity,
      visible: true,
      format: parsed.format,
      featureCount: parsed.featureCount,
      polygonCount: parsed.polygonCount,
      areaKm2: parsed.areaKm2,
      bounds: parsed.bounds,
      sourceId,
      layerIds: [fillId, lineId, labelId],
      fillId,
      lineId,
      labelId,
      cleanup: () => {
        map.off('mousemove', fillId, onMove);
        map.off('mouseleave', fillId, onLeave);
        hideTip();
      },
    };
    entries.push(entry);

    if (options.fit !== false && entry.bounds) {
      flyTo(id);
    }
    onChange(list());
    return serialize(entry);
  }

  function serialize(e) {
    return {
      id: e.id,
      name: e.name,
      color: e.color,
      fillOpacity: e.fillOpacity,
      visible: e.visible,
      format: e.format,
      featureCount: e.featureCount,
      polygonCount: e.polygonCount,
      areaKm2: e.areaKm2,
      bounds: e.bounds ? [...e.bounds] : null,
    };
  }

  function list() {
    return entries.map(serialize);
  }

  function findEntry(id) {
    return entries.find((e) => e.id === id) || null;
  }

  function setVisible(id, visible) {
    const entry = findEntry(id);
    if (!entry) return false;
    entry.visible = Boolean(visible);
    const vis = entry.visible ? 'visible' : 'none';
    for (const mlId of entry.layerIds) {
      if (map.getLayer(mlId)) map.setLayoutProperty(mlId, 'visibility', vis);
    }
    if (!entry.visible) hideTip();
    onChange(list());
    return true;
  }

  function setColor(id, color) {
    const entry = findEntry(id);
    if (!entry || !color) return false;
    const safeColor = sanitizeColor(color, '');
    if (!safeColor) return false;
    entry.color = safeColor;
    if (map.getLayer(entry.fillId)) map.setPaintProperty(entry.fillId, 'fill-color', safeColor);
    if (map.getLayer(entry.lineId)) map.setPaintProperty(entry.lineId, 'line-color', safeColor);
    onChange(list());
    return true;
  }

  function flyTo(id) {
    const entry = findEntry(id);
    if (!entry || !entry.bounds) return false;
    const [w, s, e, n] = entry.bounds;
    try {
      if (Math.abs(e - w) < 1e-5 && Math.abs(n - s) < 1e-5) {
        map.easeTo({ center: [w, s], zoom: Math.max(map.getZoom(), 7), duration: 450 });
      } else {
        map.fitBounds(
          [
            [w, s],
            [e, n],
          ],
          { padding: 56, duration: 450, maxZoom: 12 }
        );
      }
      return true;
    } catch {
      return false;
    }
  }

  function remove(id) {
    const idx = entries.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    const [entry] = entries.splice(idx, 1);
    entry.cleanup();
    for (const mlId of entry.layerIds) {
      if (map.getLayer(mlId)) map.removeLayer(mlId);
    }
    if (map.getSource(entry.sourceId)) map.removeSource(entry.sourceId);
    onChange(list());
    return true;
  }

  function clear() {
    while (entries.length) remove(entries[entries.length - 1].id);
  }

  function onStyleChanged() {
    const lc = labelColors();
    for (const entry of entries) {
      if (map.getLayer(entry.labelId)) {
        map.setPaintProperty(entry.labelId, 'text-color', lc.text);
        map.setPaintProperty(entry.labelId, 'text-halo-color', lc.halo);
      }
    }
  }

  function raiseLayers() {
    for (const entry of entries) {
      for (const mlId of entry.layerIds) {
        if (map.getLayer(mlId)) map.moveLayer(mlId);
      }
    }
  }

  return {
    importInput: addEntry,
    list,
    setVisible,
    setColor,
    flyTo,
    remove,
    clear,
    onStyleChanged,
    raiseLayers,
  };
}
