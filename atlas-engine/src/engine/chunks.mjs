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
  for (const feature of layer.data.features) {
    if (!feature.properties) continue;
    feature.properties = Object.fromEntries(Object.entries(feature.properties)
      .filter(([key]) => key.startsWith('__atlas_') || keep.has(key)));
  }
}

// Only borrow from inline sources. Index matching is lossless because the
// complete geometry sequence is compared, including ring and feature order.
export function splitLayers(webDir, layers) {
  for (const layer of layers) {
    if (layer.visible || !layer.toggleable || layer.role === 'graticule' ||
        !['lines', 'polygons', 'symbols', 'choropleth'].includes(layer.recipe)) continue;
    const data = layer.data;
    const count = data.features.length;
    if (!count) continue;
    const geometry = collection => JSON.stringify(collection.features.map(f => f.geometry));
    const candidates = layers.filter(other => other.visible && other.data?.features?.length === count);
    const key = candidates.length ? geometry(data) : null;
    const base = candidates.find(other => geometry(other.data) === key);
    const chunk = base ? {
      ...data, features: data.features.map(({ geometry, ...rest }) => rest),
    } : data;
    if (base) layer.geometryRef = base.id;
    layer.dataUrl = writeChunk(webDir, layer.id, chunk);
    layer.featureCount = count;
    layer.data = { type: 'FeatureCollection', features: [] };
  }
}
