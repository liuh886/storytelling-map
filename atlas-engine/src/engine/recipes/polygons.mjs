/*
 * Generic polygon overlay recipe.
 *
 * Features keep their original properties and receive `__atlas_cat`; styles
 * are grouped by category so each group can be rendered as an independent
 * MapLibre fill + outline pair (solid or dashed, per-group opacity/stroke).
 */

function buildGroup(key, style, params, theme, categoryField) {
  const fillColor = style.color || params.fillColor || theme.accent;
  const opacity =
    style.fillOpacity ?? style.opacity ?? params.fillOpacity ?? params.opacity ?? 0.32;
  return {
    key: categoryField ? String(key) : null,
    color: fillColor,
    fillOpacity: opacity,
    strokeColor: style.strokeColor || params.strokeColor || theme.ink,
    strokeWidth: style.strokeWidth ?? params.strokeWidth ?? 1.2,
    strokeOpacity: style.strokeOpacity ?? params.strokeOpacity ?? 0.85,
    dash: style.strokeDash || params.strokeDash || null,
  };
}

export function preparePolygons({ dataset, params, theme, layerTitle, skipFeatures = false }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('polygons: dataset has no features');
  }
  const categoryField = params.categoryField || null;
  const groups = [];
  const enriched = skipFeatures ? null : [];
  let missingCategory = 0;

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
      const key = raw === null || raw === undefined || raw === '' ? '' : String(raw);
      if (key === '') missingCategory += 1;
      let group = byKey.get(key);
      if (!group) {
        // Unlisted values get a deterministic fallback group and legend label.
        group = buildGroup(key, {}, params, theme, categoryField);
        group.label = key || '未分类';
        byKey.set(key, group);
        groups.push(group);
      }
      if (!skipFeatures) {
        enriched.push({
          ...feature,
          properties: { ...props, __atlas_cat: key },
        });
      }
    }
  } else {
    const group = buildGroup(null, params, params, theme, null);
    group.label = params.legendLabel || layerTitle || '';
    groups.push(group);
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
      shape: 'square',
      stroke: group.strokeColor,
    }));

  return {
    recipe: 'polygons',
    features: skipFeatures ? null : { type: 'FeatureCollection', features: enriched },
    legend: {
      title: layerTitle || params.legendTitle || '面要素',
      items: legendItems,
    },
    render: {
      categoryField,
      groups: groups.map(({ label, ...rest }) => rest),
    },
    stats: {
      features: features.length,
      groups: groups.length,
      missingCategory,
    },
  };
}
