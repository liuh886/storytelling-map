import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function writeChunk(webDir, id, value) {
  const bytes = JSON.stringify(value) + '\n';
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const name = `${id}.${hash}.json`;
  fs.writeFileSync(path.join(webDir, 'data', name), bytes);
  return './data/' + name;
}

// Only used for compact releases. Standalone builds keep complete feature
// properties (though default-hidden vector layers still load their payload
// lazily through dataUrl; use __atlas.ensureLayer(id) for async access).
export function pruneProperties(layer, card, locales) {
  if (!['lines', 'symbols', 'polygons', 'choropleth'].includes(layer.recipe)) return;
  const keep = new Set();
  function include(field) {
    if (typeof field !== 'string') return;
    keep.add(field);
    for (const locale of locales) keep.add(field + '_' + locale);
  }
  // Keep the same border data reusable across maps with and without name-based cards.
  if (layer.recipe === 'polygons') include('name');
  for (const item of layer.tooltip || []) {
    const field = typeof item === 'string' ? item : item.field;
    if (typeof field === 'object' && field) Object.values(field).forEach(include);
    else include(field);
  }
  if (card && (!card.layers || card.layers.includes(layer.id))) {
    include(card.matchField);
    include(card.matchField + '_en');
    if (card.matchField === 'name') include('label');
  }
  if (layer.search && typeof layer.search === 'object') {
    include(layer.search.titleField);
    include(layer.search.idField);
    for (const item of layer.search.fields || []) {
      include(typeof item === 'string' ? item : item?.field);
    }
    for (const item of layer.search.subtitleFields || []) {
      include(typeof item === 'string' ? item : item?.field);
    }
  }
  for (const feature of layer.data.features) {
    if (!feature.properties) continue;
    feature.properties = Object.fromEntries(Object.entries(feature.properties)
      .filter(([key]) => key.startsWith('__atlas_') || keep.has(key)));
  }
}

function roundNumber(value, factor) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundCoords(coords, factor) {
  if (!Array.isArray(coords)) return coords;
  if (typeof coords[0] === 'number') return coords.map((n) => roundNumber(n, factor));
  return coords.map((item) => roundCoords(item, factor));
}

function roundGeometry(geometry, factor) {
  if (!geometry || typeof geometry !== 'object') return geometry;
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return { ...geometry, geometries: geometry.geometries.map((item) => roundGeometry(item, factor)) };
  }
  if (!Array.isArray(geometry.coordinates)) return geometry;
  return { ...geometry, coordinates: roundCoords(geometry.coordinates, factor) };
}

/**
 * Pure GeoJSON payload slimmer: optionally rounds coordinates and drops empty
 * string ("") property values on non-structural keys while preserving feature
 * ids, __atlas_* attributes, keepKeys, null, 0, false, and whitespace strings.
 */
export function slimGeoJsonCollection(
  collection,
  { maxDecimals = null, dropEmptyStrings = false, keepKeys = null } = {}
) {
  if (!collection || collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    return collection;
  }
  const doRound = typeof maxDecimals === 'number' && Number.isInteger(maxDecimals) && maxDecimals >= 0;
  const factor = doRound ? 10 ** maxDecimals : 1;
  const keepSet = keepKeys instanceof Set ? keepKeys : Array.isArray(keepKeys) ? new Set(keepKeys) : null;
  if (!doRound && !dropEmptyStrings) return collection;

  const features = collection.features.map((feature) => {
    if (!feature || typeof feature !== 'object') return feature;
    const geometry = doRound ? roundGeometry(feature.geometry, factor) : feature.geometry;
    let properties = feature.properties;
    if (dropEmptyStrings && properties && typeof properties === 'object') {
      const nextProps = {};
      for (const [key, value] of Object.entries(properties)) {
        if (value === '' && key !== 'id' && !key.startsWith('__atlas_') && !(keepSet && keepSet.has(key))) {
          continue;
        }
        nextProps[key] = value;
      }
      properties = nextProps;
    }
    return { ...feature, geometry, properties };
  });
  return { ...collection, features };
}

function geometryHash(collection) {
  const hash = createHash('sha256');
  const features = collection.features;
  for (let i = 0; i < features.length; i += 1) {
    const geom = features[i].geometry;
    hash.update(geom === undefined ? 'undefined' : JSON.stringify(geom));
    hash.update('\n');
  }
  return hash.digest('hex');
}

function isScalar(value) {
  if (value === null) return true;
  const type = typeof value;
  return type === 'string' || type === 'boolean' || (type === 'number' && Number.isFinite(value));
}

function scalarToken(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'string') return `s:${value}`;
  if (type === 'boolean') return value ? 'b:1' : 'b:0';
  return `n:${Object.is(value, -0) ? '-0' : value}`;
}

function hasAllowedFeatureKeys(feature) {
  for (const key of Object.keys(feature)) {
    if (key !== 'type' && key !== 'id' && key !== 'geometry' && key !== 'properties') return false;
  }
  return true;
}

/**
 * Losslessly encode a Point GeoJSON FeatureCollection into compact columnar
 * format ("atlas-col-v1") with dictionary encoding (unique <= 40% of n) and
 * alias deduplication for strictly identical string columns.
 * Returns null if the collection is empty or contains non-Point features.
 */
export function encodeColumnarPoints(collection) {
  if (!collection || collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    return null;
  }
  const features = collection.features;
  const n = features.length;
  if (n === 0) return null;

  const lon = new Array(n);
  const lat = new Array(n);
  const keySet = new Set();
  let hasAnyId = false;

  for (let i = 0; i < n; i += 1) {
    const feature = features[i];
    if (!feature || typeof feature !== 'object' || feature.type !== 'Feature') return null;
    if (!hasAllowedFeatureKeys(feature)) return null;
    if (feature.id === null) return null;
    if (feature.id !== undefined) hasAnyId = true;
    const geom = feature.geometry;
    if (!geom || geom.type !== 'Point' || !Array.isArray(geom.coordinates) || geom.coordinates.length !== 2) {
      return null;
    }
    const [x, y] = geom.coordinates;
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
      return null;
    }
    const props = feature.properties;
    if (!props || typeof props !== 'object' || Array.isArray(props)) return null;
    lon[i] = x;
    lat[i] = y;
    const propKeys = Object.keys(props);
    for (let k = 0; k < propKeys.length; k += 1) keySet.add(propKeys[k]);
  }

  // Sort non-__atlas_* keys first so derived aliases like __atlas_cat point to category.
  const keys = [...keySet].sort((a, b) => {
    const aInternal = a.startsWith('__atlas_') ? 1 : 0;
    const bInternal = b.startsWith('__atlas_') ? 1 : 0;
    if (aInternal !== bInternal) return aInternal - bInternal;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  const maxDictSize = Math.floor(n * 0.4);
  const cols = {};
  const alias = {};
  const stringColumns = [];

  for (let k = 0; k < keys.length; k += 1) {
    const key = keys[k];
    const values = new Array(n);
    let hasUndefined = false;
    let hasNull = false;
    let allScalar = true;
    let hasString = false;
    let isStringCol = true;
    let canDict = maxDictSize > 0;
    const dictMap = canDict ? new Map() : null;
    const dict = canDict ? [] : null;
    const idx = canDict ? new Array(n) : null;

    for (let i = 0; i < n; i += 1) {
      const props = features[i].properties;
      const present = Object.hasOwn(props, key) && props[key] !== undefined;
      if (!present) {
        values[i] = undefined;
        hasUndefined = true;
        if (canDict) idx[i] = -1;
        continue;
      }
      const value = props[key];
      values[i] = value;
      if (value === null) {
        hasNull = true;
      } else if (typeof value === 'string') {
        hasString = true;
      } else {
        isStringCol = false;
      }
      if (!isScalar(value)) {
        allScalar = false;
        canDict = false;
      } else if (canDict) {
        const token = scalarToken(value);
        let dictIndex = dictMap.get(token);
        if (dictIndex === undefined) {
          if (dict.length >= maxDictSize) {
            canDict = false;
          } else {
            dictIndex = dict.length;
            dictMap.set(token, dictIndex);
            dict.push(value);
          }
        }
        if (canDict) idx[i] = dictIndex;
      }
    }

    if (isStringCol && hasString) {
      let matched = null;
      for (let s = 0; s < stringColumns.length; s += 1) {
        const candidate = stringColumns[s];
        const refValues = candidate.values;
        let same = true;
        for (let i = 0; i < n; i += 1) {
          if (values[i] !== refValues[i]) {
            same = false;
            break;
          }
        }
        if (same) {
          matched = candidate.key;
          break;
        }
      }
      if (matched !== null) {
        alias[key] = matched;
        continue;
      }
      stringColumns.push({ key, values });
    }

    if (allScalar && canDict && dict.length <= maxDictSize) {
      cols[key] = { dict, idx };
    } else if (!hasUndefined) {
      cols[key] = values;
    } else if (!hasNull) {
      cols[key] = {
        raw: values.map((v) => (v === undefined ? null : v)),
        omitNull: true,
      };
    } else {
      const missing = [];
      const raw = new Array(n);
      for (let i = 0; i < n; i += 1) {
        if (values[i] === undefined) {
          raw[i] = null;
          missing.push(i);
        } else {
          raw[i] = values[i];
        }
      }
      cols[key] = { raw, missing };
    }
  }

  const out = { format: 'atlas-col-v1', n, lon, lat };
  if (hasAnyId) {
    out.ids = features.map((feature) => (feature.id === undefined ? null : feature.id));
  }
  if (Object.keys(alias).length > 0) {
    out.alias = alias;
  }
  out.cols = cols;
  return out;
}

const COLUMNAR_POINT_THRESHOLD = 1000;

// Only borrow from inline sources. Index matching is lossless because the
// complete geometry sequence is hashed in order, including ring and feature order.
export function splitLayers(webDir, layers) {
  const hashCache = new Map();
  const getHash = (collection) => {
    let digest = hashCache.get(collection);
    if (!digest) {
      digest = geometryHash(collection);
      hashCache.set(collection, digest);
    }
    return digest;
  };
  for (const layer of layers) {
    if (layer.visible && layer.recipe === 'symbols' &&
        layer.data?.type === 'FeatureCollection' &&
        Array.isArray(layer.data.features) &&
        layer.data.features.length >= COLUMNAR_POINT_THRESHOLD) {
      const encoded = encodeColumnarPoints(layer.data);
      if (encoded) {
        layer.initialUrl = writeChunk(webDir, layer.id, encoded);
        layer.encoding = 'atlas-col-v1';
        layer.featureCount = encoded.n;
        delete layer.data;
        continue;
      }
    }
    if (layer.visible || !layer.toggleable || layer.role === 'graticule' ||
        !['lines', 'polygons', 'symbols', 'choropleth'].includes(layer.recipe)) continue;
    const data = layer.data;
    const count = data.features.length;
    if (!count) continue;
    const candidates = layers.filter(other => other.visible && other.data?.features?.length === count);
    const key = candidates.length ? getHash(data) : null;
    const base = candidates.find(other => getHash(other.data) === key);
    const chunk = base ? {
      ...data, features: data.features.map(({ geometry, ...rest }) => rest),
    } : data;
    if (base) layer.geometryRef = base.id;
    layer.dataUrl = writeChunk(webDir, layer.id, chunk);
    layer.featureCount = count;
    layer.data = { type: 'FeatureCollection', features: [] };
  }
}
