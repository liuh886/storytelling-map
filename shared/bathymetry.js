/**
 * Zero-dependency reusable Open Waters Seascape / Seamap bathymetry helper for
 * MapLibre GL JS (v5+ color-relief + raster-dem support).
 *
 * Shared contract with OceanHub (`src/lib/opportunity-map/bathymetry.ts`) and
 * `shared/bathymetry.config.json`. Land elevation (>= 0 m) is mapped to
 * transparent alpha so host coastlines, land fills and labels render cleanly
 * on top, and repeated source load failures hide the remote layer so any
 * local raster fallback (e.g., NOAA ETOPO1) shows through seamlessly.
 *
 * Attribution: © Open Waters: Seascape (https://openwaters.io/charts/seascape)
 * · © OpenStreetMap contributors · Not for navigational use.
 */

export const BATHYMETRY_SPEC = {
  id: 'openwaters-seascape-bathymetry',
  license: 'ODbL-1.0',
  notForNavigation: 'Not for navigational use',
  attribution:
    '© Open Waters: Seascape (https://openwaters.io/charts/seascape) · © OpenStreetMap contributors · Not for navigational use',
  compactAttribution:
    '<a href="https://openwaters.io/charts/seascape#license" target="_blank" rel="noopener noreferrer">© Open Waters: Seascape</a> · Not for navigational use',
  demSourceId: 'ow-seascape-dem',
  demUrl: 'https://tiles.openwaters.io/seascape/raster.json',
  demTiles: ['https://tiles.openwaters.io/seascape/{z}/{x}/{y}.webp'],
  vectorSourceId: 'ow-seascape-vector',
  vectorUrl: 'https://tiles.openwaters.io/seascape/vector.json',
  vectorTiles: ['https://tiles.openwaters.io/seascape/{z}/{x}/{y}.pbf'],
  seamapStyleUrl: 'https://tiles.openwaters.io/seamap/style.json',
  seamapTileJsonUrl: 'https://tiles.openwaters.io/seamap/tiles.json',
  reliefLayerId: 'ow-seascape-relief-layer',
  contourLayerId: 'ow-seascape-contours-layer',
  minzoom: 0,
  maxzoom: 18,
  vectorMinzoom: 4,
  vectorMaxzoom: 15,
  contourMinzoom: 5,
  tileSize: 512,
  encoding: 'terrarium',
  bounds: [-180, -85.0511287, 180, 85.0511287],
  vectorBounds: [-180, -85.026933, 180, 85.051129]
};

export const BATHYMETRY_THEMES = {
  shoal: {
    reliefOpacity: 0.78,
    contourOpacity: 0.22,
    contourColor: '#1d5d73',
    ramp: [
      [-6000, '#0d3a55'],
      [-2000, '#175473'],
      [-200, '#2c7f99'],
      [-50, '#5aa8b8'],
      [-10, '#8ec8cf'],
      [-0.01, '#b8dce0'],
      [0, 'rgba(0, 0, 0, 0)']
    ]
  },
  'ink-sea': {
    reliefOpacity: 0.88,
    contourOpacity: 0.2,
    contourColor: '#3c6f94',
    ramp: [
      [-6000, '#030d1a'],
      [-2000, '#06182c'],
      [-500, '#0c2742'],
      [-100, '#153b5c'],
      [-20, '#1e4d6e'],
      [-0.01, '#275b7c'],
      [0, 'rgba(0, 0, 0, 0)']
    ]
  },
  blueprint: {
    reliefOpacity: 0.64,
    contourOpacity: 0.28,
    contourColor: '#4da3ff',
    ramp: [
      [-6000, '#061428'],
      [-2000, '#091e3a'],
      [-500, '#0f2e57'],
      [-100, '#194375'],
      [-20, '#235a92'],
      [-0.01, '#3071ab'],
      [0, 'rgba(0, 0, 0, 0)']
    ]
  },
  mono: {
    reliefOpacity: 0.28,
    contourOpacity: 0.16,
    contourColor: '#6b7785',
    ramp: [
      [-6000, '#b8c2cc'],
      [-2000, '#c8d0d8'],
      [-200, '#d6dde3'],
      [-50, '#e2e7ec'],
      [-10, '#ebeef1'],
      [-0.01, '#f2f4f6'],
      [0, 'rgba(0, 0, 0, 0)']
    ]
  }
};

export function resolveBathymetryTheme(theme = 'light', preset = 'auto') {
  if (preset && preset !== 'auto' && BATHYMETRY_THEMES[preset]) {
    return preset;
  }
  return theme === 'dark' ? 'ink-sea' : 'shoal';
}

export function buildColorReliefExpression(presetKey) {
  const palette = BATHYMETRY_THEMES[presetKey] || BATHYMETRY_THEMES.shoal;
  const expr = ['interpolate', ['linear'], ['elevation']];
  for (const [depth, color] of palette.ramp) {
    expr.push(depth, color);
  }
  return expr;
}

export function buildBathymetryAttribution(baseAttribution = '') {
  const parts = [];
  if (baseAttribution) parts.push(String(baseAttribution).trim());
  if (!parts.some((p) => p.includes('Open Waters'))) {
    parts.push(BATHYMETRY_SPEC.attribution);
  }
  return parts.join(' · ');
}

const errorMonitors = new WeakMap();

function monitorKey(sourceId, vectorSourceId) {
  return `${sourceId}::${vectorSourceId}`;
}

function getMonitorMap(map) {
  let byKey = errorMonitors.get(map);
  if (!byKey) {
    byKey = new Map();
    errorMonitors.set(map, byKey);
  }
  return byKey;
}

/**
 * Reset accumulated error counters and degraded flags for a bathymetry overlay
 * so a subsequent retry can recover after transient offline/network failures.
 */
export function resetBathymetryErrors(map, options = {}) {
  if (!map) return;
  const sourceId = options.sourceId || BATHYMETRY_SPEC.demSourceId;
  const vectorSourceId = options.vectorSourceId || BATHYMETRY_SPEC.vectorSourceId;
  const monitor = errorMonitors.get(map)?.get(monitorKey(sourceId, vectorSourceId));
  if (!monitor) return;
  monitor.demErrors = 0;
  monitor.vectorErrors = 0;
  monitor.demDegraded = false;
  monitor.vectorDegraded = false;
}

/**
 * Installs or updates the Open Waters Seascape bathymetry raster-dem relief
 * (and optional depth contour lines) beneath `beforeId`.
 *
 * Returns `{ active, preset, attribution, degraded }`.
 */
export function ensureBathymetryLayer(map, options = {}) {
  if (!map || typeof map.addSource !== 'function' || typeof map.addLayer !== 'function') {
    return { active: false, preset: 'shoal', attribution: BATHYMETRY_SPEC.attribution, degraded: true };
  }
  const {
    theme = 'light',
    preset = 'auto',
    visible = true,
    beforeId,
    includeContours = true,
    errorThreshold = 3,
    onFallback,
    sourceId = BATHYMETRY_SPEC.demSourceId,
    vectorSourceId = BATHYMETRY_SPEC.vectorSourceId,
    reliefLayerId = BATHYMETRY_SPEC.reliefLayerId,
    contourLayerId = BATHYMETRY_SPEC.contourLayerId,
    opacityOverride
  } = options;

  const presetKey = resolveBathymetryTheme(theme, preset);
  const palette = BATHYMETRY_THEMES[presetKey];
  const reliefOpacity =
    typeof opacityOverride === 'number' && Number.isFinite(opacityOverride)
      ? opacityOverride
      : palette.reliefOpacity;

  const key = monitorKey(sourceId, vectorSourceId);
  const byKey = getMonitorMap(map);
  let monitor = byKey.get(key);
  if (!monitor) {
    monitor = {
      demErrors: 0,
      vectorErrors: 0,
      demDegraded: false,
      vectorDegraded: false,
      handler: null,
      config: null,
    };
    byKey.set(key, monitor);
  }
  // Always refresh captured references so retries and layer-order updates never hit stale closures.
  monitor.config = { sourceId, vectorSourceId, reliefLayerId, contourLayerId, errorThreshold, onFallback };
  if (!monitor.handler && typeof map.on === 'function') {
    monitor.handler = (event) => {
      const cfg = monitor.config;
      if (!cfg) return;
      const sid = event?.sourceId;
      if (sid === cfg.sourceId && !monitor.demDegraded) {
        monitor.demErrors += 1;
        if (monitor.demErrors >= cfg.errorThreshold) {
          monitor.demDegraded = true;
          try {
            if (map.getLayer(cfg.reliefLayerId)) map.setLayoutProperty(cfg.reliefLayerId, 'visibility', 'none');
          } catch {}
          if (typeof cfg.onFallback === 'function') cfg.onFallback({ sourceId: cfg.sourceId, layerId: cfg.reliefLayerId });
        }
      } else if (sid === cfg.vectorSourceId && !monitor.vectorDegraded) {
        monitor.vectorErrors += 1;
        if (monitor.vectorErrors >= cfg.errorThreshold) {
          monitor.vectorDegraded = true;
          try {
            if (map.getLayer(cfg.contourLayerId)) map.setLayoutProperty(cfg.contourLayerId, 'visibility', 'none');
          } catch {}
        }
      }
    };
    map.on('error', monitor.handler);
  }

  const effectiveBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  const reliefVisibility = visible && !monitor.demDegraded ? 'visible' : 'none';

  try {
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: 'raster-dem',
        url: BATHYMETRY_SPEC.demUrl,
        tileSize: BATHYMETRY_SPEC.tileSize,
        encoding: BATHYMETRY_SPEC.encoding
      });
    }
    if (!map.getLayer(reliefLayerId)) {
      map.addLayer(
        {
          id: reliefLayerId,
          type: 'color-relief',
          source: sourceId,
          minzoom: BATHYMETRY_SPEC.minzoom,
          maxzoom: BATHYMETRY_SPEC.maxzoom,
          layout: { visibility: reliefVisibility },
          paint: {
            'color-relief-color': buildColorReliefExpression(presetKey),
            'color-relief-opacity': reliefOpacity,
            resampling: 'linear'
          }
        },
        effectiveBefore
      );
    } else {
      map.setLayoutProperty(reliefLayerId, 'visibility', reliefVisibility);
      map.setPaintProperty(reliefLayerId, 'color-relief-color', buildColorReliefExpression(presetKey));
      map.setPaintProperty(reliefLayerId, 'color-relief-opacity', reliefOpacity);
      if (effectiveBefore) map.moveLayer(reliefLayerId, effectiveBefore);
    }
  } catch {
    monitor.demDegraded = true;
    if (typeof onFallback === 'function') onFallback({ sourceId, layerId: reliefLayerId });
  }

  if (includeContours) {
    const contourVisibility = visible && !monitor.vectorDegraded ? 'visible' : 'none';
    try {
      if (!map.getSource(vectorSourceId)) {
        map.addSource(vectorSourceId, {
          type: 'vector',
          url: BATHYMETRY_SPEC.vectorUrl
        });
      }
      if (!map.getLayer(contourLayerId)) {
        map.addLayer(
          {
            id: contourLayerId,
            type: 'line',
            source: vectorSourceId,
            'source-layer': 'contours',
            filter: ['!=', ['get', 'sys'], 'ft'],
            minzoom: BATHYMETRY_SPEC.contourMinzoom,
            layout: {
              visibility: contourVisibility,
              'line-join': 'round',
              'line-cap': 'round'
            },
            paint: {
              'line-color': palette.contourColor,
              'line-opacity': palette.contourOpacity,
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.45, 10, 0.9]
            }
          },
          effectiveBefore
        );
      } else {
        map.setLayoutProperty(contourLayerId, 'visibility', contourVisibility);
        map.setPaintProperty(contourLayerId, 'line-color', palette.contourColor);
        map.setPaintProperty(contourLayerId, 'line-opacity', palette.contourOpacity);
        if (effectiveBefore) map.moveLayer(contourLayerId, effectiveBefore);
      }
    } catch {
      monitor.vectorDegraded = true;
    }
  } else if (map.getLayer(contourLayerId)) {
    try {
      map.setLayoutProperty(contourLayerId, 'visibility', 'none');
    } catch {}
  }

  return {
    active: visible && !monitor.demDegraded,
    preset: presetKey,
    attribution: BATHYMETRY_SPEC.attribution,
    degraded: monitor.demDegraded
  };
}

export function removeBathymetryLayer(map, options = {}) {
  if (!map) return;
  const reliefLayerId = options.reliefLayerId || BATHYMETRY_SPEC.reliefLayerId;
  const contourLayerId = options.contourLayerId || BATHYMETRY_SPEC.contourLayerId;
  const sourceId = options.sourceId || BATHYMETRY_SPEC.demSourceId;
  const vectorSourceId = options.vectorSourceId || BATHYMETRY_SPEC.vectorSourceId;
  const byKey = errorMonitors.get(map);
  const key = monitorKey(sourceId, vectorSourceId);
  const monitor = byKey?.get(key);
  if (monitor) {
    if (monitor.handler && typeof map.off === 'function') {
      try {
        map.off('error', monitor.handler);
      } catch {}
    }
    byKey.delete(key);
  }
  for (const id of [contourLayerId, reliefLayerId]) {
    try {
      if (map.getLayer(id)) map.removeLayer(id);
    } catch {}
  }
  for (const id of [vectorSourceId, sourceId]) {
    try {
      if (map.getSource(id)) map.removeSource(id);
    } catch {}
  }
}
