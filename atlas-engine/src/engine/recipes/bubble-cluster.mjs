import { formatNumber } from '../themes.mjs';

function pointOf(feature, params) {
  const props = feature?.properties || {};
  if (params.latField || params.lonField) {
    const lat = Number(props[params.latField]);
    const lon = Number(props[params.lonField]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return [lon, lat];
    }
  }
  const geometry = feature?.geometry;
  if (geometry && geometry.type === 'Point' && Array.isArray(geometry.coordinates)) {
    const [lon, lat] = geometry.coordinates;
    if (Number.isFinite(lon) && Number.isFinite(lat)) return [lon, lat];
  }
  return null;
}

function scaleFn(values, params) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const rMin = params.radiusScale?.min ?? 6;
  const rMax = params.radiusScale?.max ?? 30;
  const mode = params.radiusScale?.mode || 'sqrt';
  return (value) => {
    if (!Number.isFinite(value) || max === min) return (rMin + rMax) / 2;
    const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
    return rMin + (mode === 'linear' ? t : Math.sqrt(t)) * (rMax - rMin);
  };
}

export function prepareBubbleCluster({ dataset, params, theme, layerTitle, skipFeatures = false }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('bubble-cluster: dataset has no features');
  }
  const rawPoints = skipFeatures ? null : [];
  const values = [];
  let missingValue = 0;
  let missingCoord = 0;
  for (const [index, feature] of features.entries()) {
    const props = feature?.properties || {};
    const value = props[params.valueField];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      missingValue += 1;
      continue;
    }
    const coord = pointOf(feature, params);
    if (!coord) {
      missingCoord += 1;
      continue;
    }
    values.push(value);
    if (!skipFeatures) {
      rawPoints.push({
        id: feature.id ?? `feature-${index}`,
        position: coord,
        value,
        label: params.labelField ? String(props[params.labelField] ?? '') : '',
        group: params.groupField ? String(props[params.groupField] ?? '') : '',
        properties: props,
      });
    }
  }
  if (values.length === 0) {
    throw new Error('bubble-cluster: no plottable points with valid coordinates and numeric value');
  }
  const scaleRadius = scaleFn(values, params);
  const fillColor = params.color || theme.accent;
  const points = skipFeatures
    ? null
    : rawPoints.map((point) => ({
        ...point,
        radiusPx: Number(scaleRadius(point.value).toFixed(2)),
        color: fillColor,
      }));
  values.sort((a, b) => a - b);
  const min = values[0];
  const max = values[values.length - 1];
  const mid = values[Math.floor(values.length / 2)];

  return {
    recipe: 'bubble-cluster',
    points,
    legend: {
      title: layerTitle || params.legendTitle || '气泡',
      items: [
        { label: formatNumber(min), color: fillColor, shape: 'circle', size: Number(scaleRadius(min).toFixed(1)) },
        { label: formatNumber(mid), color: fillColor, shape: 'circle', size: Number(scaleRadius(mid).toFixed(1)) },
        { label: formatNumber(max), color: fillColor, shape: 'circle', size: Number(scaleRadius(max).toFixed(1)) },
      ],
    },
    color: fillColor,
    opacity: params.opacity ?? 0.82,
    cluster: {
      enabled: params.cluster?.enabled ?? false,
      radius: params.cluster?.radius ?? 46,
      maxZoom: params.cluster?.maxZoom ?? 6,
    },
    stats: {
      features: features.length,
      plotted: values.length,
      missingValue,
      missingCoord,
      min,
      max,
    },
  };
}
