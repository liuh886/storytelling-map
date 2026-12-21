import { hexToRgb } from '../ui.js';

/* ------------------------------------------------------------ bubble */

export function createBubbleController(map, layer, getTokens) {
  const points = layer.data.points || [];
  const clusterConfig = layer.render.cluster || { enabled: false, radius: 46, maxZoom: 6 };
  const opacityOf = () => layer.render.opacity ?? 0.82;
  const pointColorOf = (point) => layer.render.color || point.color || getTokens().accent;

  function computeClusters() {
    const tokens = getTokens();
    const opacity = opacityOf();
    const zoom = map.getZoom();
    const clusterOn = clusterConfig.enabled && zoom <= clusterConfig.maxZoom;
    if (!clusterOn) {
      return points.map((point) => ({
        position: point.position,
        value: point.value,
        count: 1,
        radiusPx: point.radiusPx,
        label: point.label,
        items: [point],
        fillColor: hexToRgb(pointColorOf(point), Math.round(opacity * 255)),
      }));
    }
    const projected = points.map((point) => {
      const p = map.project(point.position);
      return { point, x: p.x, y: p.y };
    });
    const used = new Set();
    const clusters = [];
    const radius = clusterConfig.radius || 46;
    const radiusSquared = radius * radius;
    for (let i = 0; i < projected.length; i += 1) {
      if (used.has(i)) continue;
      used.add(i);
      const group = [projected[i]];
      for (let j = i + 1; j < projected.length; j += 1) {
        if (used.has(j)) continue;
        const dx = projected[j].x - projected[i].x;
        const dy = projected[j].y - projected[i].y;
        if (dx * dx + dy * dy <= radiusSquared) {
          used.add(j);
          group.push(projected[j]);
        }
      }
      const count = group.length;
      const sumX = group.reduce((acc, item) => acc + item.x, 0) / count;
      const sumY = group.reduce((acc, item) => acc + item.y, 0) / count;
      const center = map.unproject([sumX, sumY]);
      const value = group.reduce((acc, item) => acc + (Number(item.point.value) || 0), 0);
      const radiusPx = count === 1 ? group[0].point.radiusPx : Math.min(64, 12 + Math.sqrt(count) * 12);
      clusters.push({
        position: [center.lng, center.lat],
        screen: [sumX, sumY],
        value,
        count,
        radiusPx,
        label: count === 1 ? group[0].point.label : `${count} 项`,
        items: group.map((item) => item.point),
        fillColor:
          count === 1
            ? hexToRgb(pointColorOf(group[0].point), Math.round(opacity * 255))
            : hexToRgb(tokens.accent, Math.min(255, Math.round(opacity * 280))),
      });
    }
    return clusters;
  }

  return { layer, opacity: opacityOf(), labelElements: new Map(), clusters: [], computeClusters };
}

export function addBubbleLayers(map, layer, ctx) {
  const sourceId = `atlas-src-bubble-${layer.id}`;
  const layerId = `atlas-bubble-${layer.id}`;
  map.addSource(sourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: layerId,
    type: 'circle',
    source: sourceId,
    paint: {
      'circle-radius': ['get', 'radiusPx'],
      'circle-color': ['get', 'color'],
      'circle-opacity': 1,
      'circle-stroke-color': ['get', 'strokeColor'],
      'circle-stroke-width': 1.2,
      'circle-stroke-opacity': 0.9,
    },
  });
  ctx.addBinding(layer.id, layerId);
}

export function updateClusterLabels(controller, labelsHost, map, visible) {
  const existing = controller.labelElements;
  if (!visible) {
    for (const [, el] of existing) el.remove();
    existing.clear();
    return;
  }
  const clusters = controller.clusters;
  const nextIds = new Set();
  clusters.forEach((cluster, index) => {
    if (cluster.count <= 1) return;
    const screen =
      cluster.screen ||
      (() => {
        const p = map.project(cluster.position);
        return [p.x, p.y];
      })();
    const id = `${controller.layer.id}-${index}`;
    nextIds.add(id);
    let el = existing.get(id);
    if (!el) {
      el = document.createElement('span');
      el.className = 'atlas-cluster-label';
      labelsHost.appendChild(el);
      existing.set(id, el);
    }
    el.textContent = String(cluster.count);
    el.style.left = `${screen[0]}px`;
    el.style.top = `${screen[1]}px`;
  });
  for (const [id, el] of existing) {
    if (!nextIds.has(id)) {
      el.remove();
      existing.delete(id);
    }
  }
}
