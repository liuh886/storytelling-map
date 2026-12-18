/*
 * Declarative text labels / callout boxes. Geometry carries the anchor point;
 * optional labelLonField/labelLatField place the box elsewhere and a truthy
 * leaderField turns on the leader line. Plain region/sea/coord labels and
 * boxed callouts share the same layer, so they compose with symbols.
 */

const SIZES = new Set(['xs', 'sm', 'md', 'lg']);

export function prepareLabels({ dataset, params }) {
  const features = dataset?.features || [];
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('labels: dataset has no features');
  }
  const labels = [];
  let skipped = 0;
  for (const [index, feature] of features.entries()) {
    const props = feature.properties || {};
    const geom = feature.geometry;
    const anchor =
      geom && geom.type === 'Point' && Array.isArray(geom.coordinates)
        ? [Number(geom.coordinates[0]), Number(geom.coordinates[1])]
        : null;
    const text = String(props[params.textField] ?? '').trim();
    if (!anchor || !text || !Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) {
      skipped += 1;
      continue;
    }
    let labelPos = anchor;
    if (params.labelLonField && params.labelLatField) {
      const ll = Number(props[params.labelLonField]);
      const la = Number(props[params.labelLatField]);
      if (Number.isFinite(ll) && Number.isFinite(la)) labelPos = [ll, la];
    }
    const moved = Math.abs(labelPos[0] - anchor[0]) > 1e-9 || Math.abs(labelPos[1] - anchor[1]) > 1e-9;
    const leader = params.leaderField ? Boolean(props[params.leaderField]) : moved;
    const toneRaw = params.toneField ? String(props[params.toneField] ?? '') : '';
    const tone = /^[a-z][a-z0-9-]{0,23}$/.test(toneRaw) ? toneRaw : params.defaultTone || 'note';
    const sizeRaw = params.sizeField ? String(props[params.sizeField] ?? '') : '';
    const size = SIZES.has(sizeRaw) ? sizeRaw : params.defaultSize || 'sm';
    const sub = params.subField ? String(props[params.subField] ?? '').trim() : '';
    labels.push({
      id: feature.id ?? `label-${index}`,
      position: anchor,
      labelPosition: labelPos,
      text,
      sub,
      tone,
      size,
      leader,
      properties: props,
    });
  }
  if (labels.length === 0) throw new Error('labels: no valid label records with text and point coordinates');
  return {
    recipe: 'labels',
    labels,
    legend: { title: '', items: [] },
    render: { textField: params.textField, subField: params.subField || null },
    stats: { features: features.length, labels: labels.length, skipped },
  };
}
