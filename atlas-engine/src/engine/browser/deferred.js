import { isColumnarPayload, decodeColumnarPoints } from './columnar.js';

export async function fetchWithTimeout(url, timeoutMs = 30000, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    } catch {
      controller.abort();
    }
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function restoreFeatures(layer, data, layers) {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) ||
      data.features.length !== layer.featureCount) throw new Error('Invalid layer: ' + layer.id);
  if (layer.geometryRef) {
    const base = layers.find(item => item.id === layer.geometryRef)?.data?.features;
    if (base?.length !== layer.featureCount) throw new Error('Invalid geometry: ' + layer.id);
    data.features.forEach((feature, i) => { feature.geometry = base[i].geometry; });
  }
  return data;
}

export function createLayerLoader(layers, map, state) {
  const pending = new Map();
  const loaded = new Set();
  async function load(layer) {
    const response = await fetchWithTimeout(layer.dataUrl, 30000);
    if (!response.ok) throw new Error(layer.id + ' HTTP ' + response.status);
    const payload = await response.json();
    const decoded = isColumnarPayload(payload) ? decodeColumnarPoints(payload) : payload;
    const data = restoreFeatures(layer, decoded, layers);
    layer.data = data;
    const source = map.getSource('atlas-src-' + layer.id);
    if (!source || typeof source.setData !== 'function') {
      throw new Error('Source unavailable: ' + layer.id);
    }
    source.setData(data);
    loaded.add(layer.id);
  }
  function ensure(layer) {
    if (!layer?.dataUrl || loaded.has(layer.id)) return Promise.resolve();
    if (!pending.has(layer.id)) {
      const task = load(layer).finally(() => pending.delete(layer.id));
      pending.set(layer.id, task);
    }
    return pending.get(layer.id);
  }
  return {
    ensure,
    needsLoad: (layer) => Boolean(layer?.dataUrl && !loaded.has(layer.id)),
    // Failures reset their layer toggle; readiness waits for in-flight work to
    // settle without turning an optional-layer error into a global rejection.
    wait: () => Promise.allSettled([...pending.values()]).then(() => undefined),
  };
}
