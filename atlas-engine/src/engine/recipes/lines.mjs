/* Generic line overlay recipe (pipelines, cables, graticules). */

function buildGroup(key, style, params, theme, categoryField) {
  return {
    key: categoryField ? String(key) : null,
    color: style.color || params.color || theme.accent,
    width: style.width ?? style.strokeWidth ?? params.width ?? 2,
    opacity: style.opacity ?? style.strokeOpacity ?? params.opacity ?? 0.9,
    dash: style.dash ?? style.strokeDash ?? params.dash ?? null,
    lineCap: params.lineCap || 'round',
  };
}

export function prepareLines({ dataset, params, theme, layerTitle, skipFeatures = false }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('lines: dataset has no features');
  }
  const categoryField = params.categoryField || null;
  const groups = [];
  const enriched = skipFeatures ? null : [];
  if (categoryField) {
    const categories = params.categories || {};
    const byKey = new Map();
    for (const [key, style] of Object.entries(categories)) {
      const group = buildGroup(key, style || {}, params, theme, categoryField);
      group.label = (style && style.label) || key;
      byKey.set(key, group);
      groups.push(group);
    }
    for (const feature of features) {
      const props = feature.properties || {};
      const raw = props[categoryField];
      const key = raw === null || raw === undefined ? '' : String(raw);
      let group = byKey.get(key);
      if (!group) {
        group = buildGroup(key, {}, params, theme, categoryField);
        group.label = key || '未分类';
        byKey.set(key, group);
        groups.push(group);
      }
      if (!skipFeatures) enriched.push({ ...feature, properties: { ...props, __atlas_cat: key } });
    }
  } else {
    groups.push({ ...buildGroup(null, params, params, theme, null), label: params.legendLabel || '' });
    if (!skipFeatures) {
      for (const feature of features) {
        enriched.push({ ...feature, properties: { ...(feature.properties || {}) } });
      }
    }
  }
  const legendItems = groups
    .filter((group) => group.label)
    .map((group) => ({
      label: group.label,
      color: group.color,
      shape: 'line',
      dash: group.dash || undefined,
    }));
  return {
    recipe: 'lines',
    features: skipFeatures ? null : { type: 'FeatureCollection', features: enriched },
    legend: { title: layerTitle || params.legendTitle || '线要素', items: legendItems },
    render: {
      categoryField,
      groups: groups.map(({ label, ...rest }) => rest),
    },
    stats: { features: features.length, groups: groups.length },
  };
}
