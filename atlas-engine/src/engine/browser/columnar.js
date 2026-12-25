/*
 * Browser decoder for compact columnar point payloads ("atlas-col-v1").
 * Restores a lossless GeoJSON FeatureCollection in a single tight pass.
 */

export const COLUMNAR_FORMAT = 'atlas-col-v1';

export function isColumnarPayload(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    value.format === COLUMNAR_FORMAT &&
    Number.isInteger(value.n) &&
    value.n >= 0 &&
    Array.isArray(value.lon) &&
    Array.isArray(value.lat) &&
    value.cols &&
    typeof value.cols === 'object' &&
    !Array.isArray(value.cols)
  );
}

function isDictColumn(col) {
  return Boolean(
    col &&
    typeof col === 'object' &&
    !Array.isArray(col) &&
    Array.isArray(col.dict) &&
    Array.isArray(col.idx)
  );
}

function isSparseRawColumn(col) {
  return Boolean(
    col &&
    typeof col === 'object' &&
    !Array.isArray(col) &&
    Array.isArray(col.raw)
  );
}

function compileColumn(key, col, n) {
  if (isDictColumn(col)) {
    if (col.idx.length !== n) throw new Error(`Invalid columnar index length for "${key}"`);
    return { key, kind: 'dict', dict: col.dict, idx: col.idx };
  }
  if (Array.isArray(col)) {
    if (col.length !== n) throw new Error(`Invalid columnar array length for "${key}"`);
    return { key, kind: 'raw', raw: col };
  }
  if (isSparseRawColumn(col)) {
    if (col.raw.length !== n) throw new Error(`Invalid columnar raw length for "${key}"`);
    if (col.omitNull === true) return { key, kind: 'raw-omit-null', raw: col.raw };
    const missing = Array.isArray(col.missing) && col.missing.length ? new Set(col.missing) : null;
    return missing ? { key, kind: 'raw-missing', raw: col.raw, missing } : { key, kind: 'raw', raw: col.raw };
  }
  throw new Error(`Unsupported columnar column encoding for "${key}"`);
}

export function decodeColumnarPoints(payload) {
  if (!isColumnarPayload(payload)) throw new Error('Invalid columnar point payload');
  const { n, lon, lat, ids, alias, cols } = payload;
  if (lon.length !== n || lat.length !== n) {
    throw new Error('Columnar coordinate length mismatch');
  }
  if (ids !== undefined && (!Array.isArray(ids) || ids.length !== n)) {
    throw new Error('Columnar ids length mismatch');
  }

  const dictCols = [];
  const rawCols = [];
  const omitNullCols = [];
  const missingCols = [];
  const pushCompiled = (entry) => {
    if (entry.kind === 'dict') dictCols.push(entry);
    else if (entry.kind === 'raw') rawCols.push(entry);
    else if (entry.kind === 'raw-omit-null') omitNullCols.push(entry);
    else missingCols.push(entry);
  };
  const colKeys = Object.keys(cols);
  for (let c = 0; c < colKeys.length; c += 1) {
    const key = colKeys[c];
    pushCompiled(compileColumn(key, cols[key], n));
  }
  if (alias && typeof alias === 'object' && !Array.isArray(alias)) {
    const aliasKeys = Object.keys(alias);
    for (let a = 0; a < aliasKeys.length; a += 1) {
      const key = aliasKeys[a];
      const target = alias[key];
      if (typeof target !== 'string' || !Object.hasOwn(cols, target)) {
        throw new Error(`Invalid columnar alias "${key}" -> "${target}"`);
      }
      pushCompiled(compileColumn(key, cols[target], n));
    }
  }

  const dictCount = dictCols.length;
  const rawCount = rawCols.length;
  const omitNullCount = omitNullCols.length;
  const missingCount = missingCols.length;
  const hasIds = Array.isArray(ids);
  const features = new Array(n);

  for (let i = 0; i < n; i += 1) {
    const properties = {};
    for (let c = 0; c < dictCount; c += 1) {
      const entry = dictCols[c];
      const idx = entry.idx[i];
      if (idx !== -1) properties[entry.key] = entry.dict[idx];
    }
    for (let c = 0; c < rawCount; c += 1) {
      const entry = rawCols[c];
      properties[entry.key] = entry.raw[i];
    }
    for (let c = 0; c < omitNullCount; c += 1) {
      const entry = omitNullCols[c];
      const value = entry.raw[i];
      if (value !== null) properties[entry.key] = value;
    }
    for (let c = 0; c < missingCount; c += 1) {
      const entry = missingCols[c];
      if (!entry.missing.has(i)) properties[entry.key] = entry.raw[i];
    }
    const feature = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon[i], lat[i]] },
      properties,
    };
    if (hasIds) {
      const id = ids[i];
      if (id !== null && id !== undefined) feature.id = id;
    }
    features[i] = feature;
  }

  return { type: 'FeatureCollection', features };
}
