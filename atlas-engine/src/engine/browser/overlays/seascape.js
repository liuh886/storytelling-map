/*
 * Open Waters Seascape high-resolution bathymetry overlay controller for Map Atlas.
 *
 * Reuses the canonical shared contract (`shared/bathymetry.js`) so OceanHub and
 * Storytelling-map stay in lockstep on source URLs, palettes, attribution, and
 * graceful offline degradation.
 */
import {
  BATHYMETRY_SPEC,
  ensureBathymetryLayer,
  resetBathymetryErrors,
  buildBathymetryAttribution,
} from '../../../../../shared/bathymetry.js';
import { DARK_STYLES } from '../core/shared.js';

const SEASCAPE_CUSTOM_LINE_ID = 'atlas-seascape-custom-contours';
const SEASCAPE_CUSTOM_LABEL_ID = 'atlas-seascape-custom-labels';

/** Map any Map Atlas style id to a Seascape palette preset & theme polarity. */
export function resolveSeascapeStyle(styleId) {
  if (styleId === 'blueprint') return { theme: 'dark', preset: 'blueprint' };
  if (styleId === 'mono' || styleId === 'neutral') return { theme: 'light', preset: 'mono' };
  if (DARK_STYLES.has(styleId)) return { theme: 'dark', preset: 'ink-sea' };
  return { theme: 'light', preset: 'shoal' };
}

export function isSeascapeProjectionSupported(projectionId) {
  return projectionId === 'mercator' || projectionId === 'globe';
}

function customContourFilter(depthsM) {
  if (!Array.isArray(depthsM) || !depthsM.length) return ['==', ['literal', 1], 0];
  // Seascape vector tiles store contour depth in `depth` or `ele` (negative or positive meters).
  const values = [];
  for (const d of depthsM) {
    if (!Number.isFinite(d) || d <= 0) continue;
    const rounded = Math.round(d * 10) / 10;
    values.push(rounded, -rounded);
  }
  if (!values.length) return ['==', ['literal', 1], 0];
  return [
    'all',
    ['!=', ['get', 'sys'], 'ft'],
    [
      'any',
      ['in', ['to-number', ['get', 'depth'], -999999], ['literal', values]],
      ['in', ['to-number', ['get', 'ele'], -999999], ['literal', values]],
    ],
  ];
}

function customHighlightColors(styleId) {
  const dark = DARK_STYLES.has(styleId);
  return dark
    ? { line: '#fbbf24', text: '#fef3c7', halo: 'rgba(6, 17, 30, 0.92)' }
    : { line: '#b45309', text: '#7c2d12', halo: 'rgba(255, 255, 255, 0.94)' };
}

export function createSeascapeController(map, opts = {}) {
  let enabled = Boolean(opts.initialEnabled);
  let styleId = opts.initialStyle || 'neutral';
  let projectionId = opts.initialProjection || 'mercator';
  let customDepths = Array.isArray(opts.initialCustomDepths) ? [...opts.initialCustomDepths] : [];
  let degraded = false;
  let installed = false;
  const getBeforeId = typeof opts.getBeforeId === 'function' ? opts.getBeforeId : () => undefined;
  const onStatusChange = typeof opts.onStatusChange === 'function' ? opts.onStatusChange : () => {};

  function effectiveVisible() {
    return enabled && !degraded && isSeascapeProjectionSupported(projectionId);
  }

  function syncCustomContourLayers(beforeId) {
    if (!installed || !map.getSource(BATHYMETRY_SPEC.vectorSourceId)) return;
    const show = effectiveVisible() && customDepths.length > 0;
    const filter = customContourFilter(customDepths);
    const colors = customHighlightColors(styleId);
    const effectiveBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;

    if (!map.getLayer(SEASCAPE_CUSTOM_LINE_ID)) {
      map.addLayer(
        {
          id: SEASCAPE_CUSTOM_LINE_ID,
          type: 'line',
          source: BATHYMETRY_SPEC.vectorSourceId,
          'source-layer': 'contours',
          minzoom: BATHYMETRY_SPEC.contourMinzoom,
          filter,
          layout: {
            visibility: show ? 'visible' : 'none',
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': colors.line,
            'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 10, 2.5, 14, 3.2],
            'line-opacity': 0.92,
          },
        },
        effectiveBefore
      );
    } else {
      map.setFilter(SEASCAPE_CUSTOM_LINE_ID, filter);
      map.setLayoutProperty(SEASCAPE_CUSTOM_LINE_ID, 'visibility', show ? 'visible' : 'none');
      map.setPaintProperty(SEASCAPE_CUSTOM_LINE_ID, 'line-color', colors.line);
      if (effectiveBefore) map.moveLayer(SEASCAPE_CUSTOM_LINE_ID, effectiveBefore);
    }

    if (!map.getLayer(SEASCAPE_CUSTOM_LABEL_ID)) {
      map.addLayer(
        {
          id: SEASCAPE_CUSTOM_LABEL_ID,
          type: 'symbol',
          source: BATHYMETRY_SPEC.vectorSourceId,
          'source-layer': 'contours',
          minzoom: BATHYMETRY_SPEC.contourMinzoom,
          filter,
          layout: {
            visibility: show ? 'visible' : 'none',
            'symbol-placement': 'line',
            'symbol-spacing': 220,
            'text-field': [
              'concat',
              ['to-string', ['abs', ['coalesce', ['to-number', ['get', 'depth']], ['to-number', ['get', 'ele']], 0]]],
              ' m',
            ],
            'text-size': 11.5,
            'text-keep-upright': true,
            'text-max-angle': 30,
          },
          paint: {
            'text-color': colors.text,
            'text-halo-color': colors.halo,
            'text-halo-width': 1.6,
          },
        },
        effectiveBefore
      );
    } else {
      map.setFilter(SEASCAPE_CUSTOM_LABEL_ID, filter);
      map.setLayoutProperty(SEASCAPE_CUSTOM_LABEL_ID, 'visibility', show ? 'visible' : 'none');
      map.setPaintProperty(SEASCAPE_CUSTOM_LABEL_ID, 'text-color', colors.text);
      map.setPaintProperty(SEASCAPE_CUSTOM_LABEL_ID, 'text-halo-color', colors.halo);
      if (effectiveBefore) map.moveLayer(SEASCAPE_CUSTOM_LABEL_ID, effectiveBefore);
    }
  }

  function apply() {
    const show = effectiveVisible();
    // Avoid adding remote raster-dem/vector sources until the user actually enables Seascape.
    if (!installed && !show) return { active: false, degraded };
    const beforeId = getBeforeId();
    const { theme, preset } = resolveSeascapeStyle(styleId);
    const result = ensureBathymetryLayer(map, {
      theme,
      preset,
      visible: show,
      beforeId,
      includeContours: true,
      onFallback: () => {
        degraded = true;
        syncCustomContourLayers(getBeforeId());
        onStatusChange({ enabled, active: false, degraded: true, supported: isSeascapeProjectionSupported(projectionId) });
      },
    });
    installed = true;
    degraded = Boolean(result.degraded);
    syncCustomContourLayers(beforeId);
    onStatusChange({
      enabled,
      active: effectiveVisible(),
      degraded,
      supported: isSeascapeProjectionSupported(projectionId),
    });
    return { active: effectiveVisible(), degraded };
  }

  if (enabled) apply();

  return {
    setEnabled(next) {
      enabled = Boolean(next);
      if (enabled) {
        degraded = false;
        resetBathymetryErrors(map);
      }
      return apply();
    },
    isEnabled: () => enabled,
    isActive: () => effectiveVisible(),
    isDegraded: () => degraded,
    isSupportedProjection: (proj = projectionId) => isSeascapeProjectionSupported(proj),
    setStyle(nextStyleId) {
      styleId = nextStyleId || styleId;
      if (installed) apply();
    },
    setProjection(nextProjectionId) {
      projectionId = nextProjectionId || projectionId;
      if (installed || enabled) apply();
    },
    setCustomIsobaths(depthsM) {
      customDepths = Array.isArray(depthsM) ? [...depthsM] : [];
      if (installed) syncCustomContourLayers(getBeforeId());
    },
    reposition() {
      if (!installed) return;
      const beforeId = getBeforeId();
      const effectiveBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
      for (const id of [
        BATHYMETRY_SPEC.reliefLayerId,
        BATHYMETRY_SPEC.contourLayerId,
        SEASCAPE_CUSTOM_LINE_ID,
        SEASCAPE_CUSTOM_LABEL_ID,
      ]) {
        if (map.getLayer(id)) {
          if (effectiveBefore) map.moveLayer(id, effectiveBefore);
        }
      }
    },
    getAttribution: () => buildBathymetryAttribution(''),
    getLayerIds: () => [
      BATHYMETRY_SPEC.reliefLayerId,
      BATHYMETRY_SPEC.contourLayerId,
      SEASCAPE_CUSTOM_LINE_ID,
      SEASCAPE_CUSTOM_LABEL_ID,
    ],
  };
}
