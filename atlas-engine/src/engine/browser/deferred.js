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
  async function load(layer) {
    const response = await fetch(layer.dataUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(layer.id + ' HTTP ' + response.status);
    const data = restoreFeatures(layer, await response.json(), layers);
    const noData = layer.styleVariants?.[state.style]?.noDataColor;
    if (noData) {
      for (const { properties } of data.features) {
        if (properties?.__atlas_class === -1) properties.__atlas_color = noData;
      }
    }
    layer.data = data;
    await map.getSource('atlas-src-' + layer.id).setData(data);
    delete layer.dataUrl;
  }
  function ensure(layer) {
    if (!pending.has(layer.id)) {
      const task = load(layer).finally(() => pending.delete(layer.id));
      pending.set(layer.id, task);
    }
    return pending.get(layer.id);
  }
  return {
    ensure,
    // Failures reset their layer toggle; readiness waits for in-flight work to
    // settle without turning an optional-layer error into a global rejection.
    wait: () => Promise.allSettled([...pending.values()]).then(() => undefined),
  };
}
