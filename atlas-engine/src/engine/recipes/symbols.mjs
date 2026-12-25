/* Categorical point symbols (circle / square / triangle / diamond / ring). */

const SHAPES = new Set(['circle', 'square', 'triangle', 'diamond', 'ring']);

function buildGroup(key, style, params, theme, categoryField) {
  const shape = SHAPES.has(style.shape) ? style.shape : SHAPES.has(params.shape) ? params.shape : 'circle';
  return {
    key: categoryField ? String(key) : null,
    color: style.color || params.color || theme.accent,
    shape,
    sizePx: style.sizePx ?? style.size ?? params.sizePx ?? 10,
    strokeColor: style.strokeColor || params.strokeColor || theme.surface,
    strokeWidth: style.strokeWidth ?? params.strokeWidth ?? 1.4,
    opacity: style.opacity ?? params.opacity ?? 1,
  };
}

export function prepareSymbols({ dataset, params, theme, layerTitle, skipFeatures = false }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('symbols: dataset has no features');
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
      shape: group.shape,
      size: group.sizePx,
      stroke: group.strokeColor,
    }));
  return {
    recipe: 'symbols',
    features: skipFeatures ? null : { type: 'FeatureCollection', features: enriched },
    legend: { title: layerTitle || params.legendTitle || '符号点', items: legendItems },
    render: {
      categoryField,
      groups: groups.map(({ label, ...rest }) => rest),
    },
    stats: { features: features.length, groups: groups.length, shapes: [...new Set(groups.map((g) => g.shape))] },
  };
}
