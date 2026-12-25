import { formatNumber, schemeColors } from '../themes.mjs';

function numericValues(features, field) {
  return features
    .map((feature) => feature?.properties?.[field])
    .filter((value) => typeof value === 'number' && Number.isFinite(value));
}

function quantileThresholds(sorted, classes) {
  const thresholds = [];
  for (let i = 1; i < classes; i += 1) {
    const index = Math.min(sorted.length - 1, Math.floor((sorted.length * i) / classes));
    let value = sorted[index];
    const previous = thresholds[thresholds.length - 1];
    if (previous !== undefined && value <= previous) {
      // Walk forward past ties so class breaks remain strictly increasing.
      let j = index;
      while (j < sorted.length - 1 && sorted[j] <= previous) j += 1;
      value = sorted[j];
      if (value <= previous) {
        value = previous + Number.EPSILON * Math.max(1, Math.abs(previous));
      }
    }
    thresholds.push(value);
  }
  return thresholds;
}

function equalThresholds(min, max, classes) {
  if (min === max) return [];
  const thresholds = [];
  for (let i = 1; i < classes; i += 1) thresholds.push(min + ((max - min) * i) / classes);
  return thresholds;
}

export function classIndex(value, thresholds) {
  for (let i = 0; i < thresholds.length; i += 1) {
    if (value <= thresholds[i]) return i;
  }
  return thresholds.length;
}

function buildLegendLabels(thresholds, colors, min, max, type) {
  const items = [];
  if (thresholds.length === 0) {
    items.push({ label: formatNumber(min), color: colors[0] });
    return items;
  }
  for (let i = 0; i < colors.length; i += 1) {
    let label;
    if (i === 0) label = `≤ ${formatNumber(thresholds[0])}`;
    else if (i === colors.length - 1) label = `> ${formatNumber(thresholds[thresholds.length - 1])}`;
    else label = `${formatNumber(thresholds[i - 1])} – ${formatNumber(thresholds[i])}`;
    if (type === 'quantile' || type === 'equal') {
      // Range labels are compact enough; keep no extra suffix.
    }
    items.push({ label, color: colors[i] });
  }
  return items;
}

/**
 * Enrich a polygon dataset with __atlas_color and compute a deterministic
 * legend shared by the web page and PNG export.
 */
export function prepareChoropleth({ dataset, params, theme, layerTitle, skipFeatures = false }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('choropleth: dataset has no features');
  }
  const values = numericValues(features, params.valueField);
  if (values.length === 0) {
    throw new Error(`choropleth: valueField "${params.valueField}" has no numeric values`);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const scale = params.scale;
  let thresholds;
  let colors;
  if (scale.type === 'threshold') {
    thresholds = [...scale.thresholds].sort((a, b) => a - b);
    colors = [...scale.colors];
  } else {
    colors = schemeColors(scale.scheme, scale.classes);
    thresholds = scale.type === 'quantile' ? quantileThresholds(sorted, scale.classes) : equalThresholds(min, max, scale.classes);
    if (thresholds.length === 0) colors = [colors[colors.length - 1]];
  }
  const noDataColor = scale.noDataColor || theme.noData;
  const classCounts = new Array(colors.length).fill(0);
  let missing = 0;
  const enrichedFeatures = skipFeatures ? null : [];
  for (const feature of features) {
    const raw = feature?.properties?.[params.valueField];
    let color = noDataColor;
    let classIdx = -1;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      classIdx = classIndex(raw, thresholds);
      color = colors[Math.min(classIdx, colors.length - 1)];
      classCounts[classIdx] += 1;
    } else {
      missing += 1;
    }
    if (!skipFeatures) {
      enrichedFeatures.push({
        ...feature,
        properties: {
          ...(feature.properties || {}),
          __atlas_color: color,
          __atlas_value: typeof raw === 'number' && Number.isFinite(raw) ? raw : null,
          __atlas_class: classIdx,
        },
      });
    }
  }

  return {
    layerId: null,
    recipe: 'choropleth',
    features: skipFeatures ? null : { type: 'FeatureCollection', features: enrichedFeatures },
    legend: {
      title: layerTitle || params.legendTitle || `${params.valueField}`,
      items: buildLegendLabels(thresholds, colors, min, max, scale.type),
      noDataColor,
      missing,
    },
    opacity: params.scale.opacity ?? params.opacity ?? 0.86,
    strokeColor: params.strokeColor || theme.surface,
    strokeWidth: params.strokeWidth ?? 0.6,
    stats: {
      features: features.length,
      numeric: values.length,
      missing,
      min,
      max,
      thresholds,
      classCounts,
    },
  };
}
