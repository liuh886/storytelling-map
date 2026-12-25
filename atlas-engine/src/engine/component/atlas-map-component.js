/*
 * Map Atlas interactive map component (browser runtime).
 *
 * Owns the MapLibre map lifecycle for consumers such as OceanHub:
 *   - map creation, flat-map defaults, controls, worker URL, aria label
 *   - basemap style per theme + theme observation + style swap
 *   - network-error / timeout fallback style
 *   - declarative base sources, SDF images and theme-dependent layer specs
 *   - event wiring and a small renderer-neutral facade over the native map
 *
 * It has one runtime dependency (`maplibre-gl`) so host applications that
 * already bundle MapLibre can vendor this file directly. The component does
 * not know OceanHub domain types; callers pass plain layer/source specs.
 */
import {
  AttributionControl,
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl
} from 'maplibre-gl';

/**
 * @param {object} options
 * @param {string|HTMLElement} options.container
 * @param {[number, number]} options.center
 * @param {number} options.zoom
 * @param {number} [options.minZoom]
 * @param {number} [options.maxZoom]
 * @param {string|null} [options.workerUrl]
 * @param {string} [options.attribution]
 * @param {string} [options.ariaLabel]
 * @param {() => 'dark'|'light'} options.resolveTheme
 * @param {(theme:'dark'|'light') => string|object} options.styleForTheme
 * @param {(theme:'dark'|'light') => object} [options.fallbackStyleForTheme]
 * @param {Array<{id:string, definition:object}>} [options.sources]
 * @param {(theme:'dark'|'light') => object[]} [options.layersForTheme]
 * @param {() => Array<{id:string, image:any, options?:object}>} [options.images]
 * @param {() => void} [options.onStyleLoad]
 * @param {(theme:'dark'|'light') => void} [options.onStyleChangeStart]
 * @param {() => void} [options.onFallback]
 * @param {() => void} [options.onMoveEnd]
 * @param {(point:{x:number,y:number}) => void} [options.onClick]
 * @param {(point:{x:number,y:number}) => void} [options.onMouseMove]
 * @param {() => void} [options.onMouseLeave]
 * @param {() => void} [options.onReadyTimeout]
 */
export function createAtlasMap(options = {}) {
  const {
    container,
    center = [0, 0],
    zoom = 1,
    minZoom = 0,
    maxZoom = 22,
    workerUrl = null,
    attribution = '',
    ariaLabel = '',
    resolveTheme = () => 'dark',
    styleForTheme,
    fallbackStyleForTheme = null,
    sources = [],
    layersForTheme = () => [],
    images = () => [],
    onStyleLoad = () => {},
    onStyleChangeStart = () => {},
    onFallback = () => {},
    onMoveEnd = () => {},
    onClick = () => {},
    onMouseMove = () => {},
    onMouseLeave = () => {},
    onReadyTimeout = () => {},
    fallbackTimeoutMs = 4500,
    readyTimeoutMs = 8000,
  } = options;

  if (!container) throw new Error('createAtlasMap: container is required');
  if (typeof styleForTheme !== 'function') throw new Error('createAtlasMap: styleForTheme is required');
  const element = typeof container === 'string' ? document.getElementById(container) : container;
  if (!element) throw new Error('createAtlasMap: container element not found');

  if (workerUrl) setWorkerUrl(workerUrl);

  let theme = resolveTheme();
  let styleReady = false;
  let fallbackApplied = false;
  let destroyed = false;
  let errorCount = 0;
  let fallbackTimer = null;
  let readyTimer = null;

  const nativeMap = new MapLibreMap({
    container: element,
    style: styleForTheme(theme),
    center,
    zoom,
    minZoom,
    maxZoom,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    antialias: true,
    maplibreLogo: false,
    attributionControl: false,
  });

  nativeMap.addControl(
    new NavigationControl({ showCompass: false, showZoom: true, visualizePitch: false }),
    'top-right'
  );
  nativeMap.addControl(new ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
  nativeMap.addControl(
    new AttributionControl({ compact: true, customAttribution: attribution }),
    'bottom-right'
  );
  nativeMap.touchZoomRotate.disableRotation();
  nativeMap.dragRotate.disable();
  nativeMap.keyboard.enable();
  if (ariaLabel) nativeMap.getCanvas().setAttribute('aria-label', ariaLabel);

  const canvas = nativeMap.getCanvas();

  function installBaseContent() {
    try {
      for (const image of images() || []) {
        if (!image || !image.id) continue;
        if (!nativeMap.hasImage(image.id)) {
          nativeMap.addImage(image.id, image.image, image.options ?? { sdf: true, pixelRatio: 1 });
        }
      }
    } catch (error) {
      console.warn('[atlas-component] image installation failed', error);
    }
    for (const source of sources || []) {
      if (source && source.id && source.definition && !nativeMap.getSource(source.id)) {
        nativeMap.addSource(source.id, source.definition);
      }
    }
    for (const layer of layersForTheme(theme) || []) {
      if (layer && layer.id && !nativeMap.getLayer(layer.id)) nativeMap.addLayer(layer);
    }
  }

  function clearFallbackTimer() {
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function scheduleFallbackTimer() {
    clearFallbackTimer();
    fallbackTimer = window.setTimeout(() => {
      fallbackTimer = null;
      if (!styleReady) applyFallback();
    }, fallbackTimeoutMs);
  }

  function handleStyleLoad() {
    if (destroyed) return;
    styleReady = true;
    errorCount = 0;
    clearFallbackTimer();
    if (readyTimer !== null) {
      window.clearTimeout(readyTimer);
      readyTimer = null;
    }
    theme = resolveTheme();
    installBaseContent();
    onStyleLoad(theme, { fallback: fallbackApplied });
  }

  function applyFallback() {
    if (destroyed || styleReady || fallbackApplied || typeof fallbackStyleForTheme !== 'function') return;
    fallbackApplied = true;
    clearFallbackTimer();
    onFallback();
    try {
      nativeMap.setStyle(fallbackStyleForTheme(theme));
    } catch (error) {
      console.warn('[atlas-component] fallback style failed', error);
    }
  }

  function handleError(event) {
    if (destroyed || styleReady) return;
    // Ignore isolated tile/source errors; only fall back on fatal style failures,
    // repeated errors, or when the fallback timeout expires.
    if (event && event.sourceId) return;
    errorCount += 1;
    const message = String(event?.error?.message || event?.error || '');
    const fatalStyle = /style|failed to fetch|networkerror/i.test(message) && !nativeMap.isStyleLoaded?.();
    if (fatalStyle || errorCount >= 3) applyFallback();
  }

  function handleMoveEnd() {
    onMoveEnd();
  }

  function handleClick(event) {
    if (event && event.point) onClick(event.point);
  }

  function handleMouseMove(event) {
    if (event && event.point) onMouseMove(event.point);
  }

  function handleMouseLeave() {
    onMouseLeave();
  }

  nativeMap.on('style.load', handleStyleLoad);
  nativeMap.on('error', handleError);
  nativeMap.on('moveend', handleMoveEnd);
  nativeMap.on('click', handleClick);
  nativeMap.on('mousemove', handleMouseMove);
  canvas.addEventListener('mouseleave', handleMouseLeave);

  scheduleFallbackTimer();
  readyTimer = window.setTimeout(() => {
    readyTimer = null;
    if (!destroyed && !styleReady) onReadyTimeout();
  }, readyTimeoutMs);

  let disconnectTheme = () => {};
  if (typeof MutationObserver !== 'undefined') {
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (destroyed) return;
      const nextTheme = resolveTheme();
      if (nextTheme === theme) return;
      theme = nextTheme;
      styleReady = false;
      fallbackApplied = false;
      errorCount = 0;
      scheduleFallbackTimer();
      onStyleChangeStart(theme);
      try {
        nativeMap.setStyle(styleForTheme(theme));
      } catch (error) {
        console.warn('[atlas-component] theme style swap failed', error);
      }
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    disconnectTheme = () => observer.disconnect();
  }

  const component = {
    getNativeMap: () => nativeMap,
    getTheme: () => theme,
    isStyleReady: () => styleReady,
    getSource: (id) => nativeMap.getSource(id),
    getLayer: (id) => nativeMap.getLayer(id),
    getLayoutProperty: (id, name) => nativeMap.getLayoutProperty(id, name),
    getPaintProperty: (id, name) => nativeMap.getPaintProperty(id, name),
    setLayoutProperty: (id, name, value) => nativeMap.setLayoutProperty(id, name, value),
    setPaintProperty: (id, name, value) => nativeMap.setPaintProperty(id, name, value),
    setFilter: (id, filter) => nativeMap.setFilter(id, filter),
    setFeatureState: (feature, state) => nativeMap.setFeatureState(feature, state),
    queryRenderedFeatures: (geometry, options) => nativeMap.queryRenderedFeatures(geometry, options),
    addSource: (id, source) => nativeMap.addSource(id, source),
    removeSource: (id) => nativeMap.removeSource(id),
    addLayer: (layer, beforeId) => nativeMap.addLayer(layer, beforeId),
    removeLayer: (id) => nativeMap.removeLayer(id),
    getCanvas: () => nativeMap.getCanvas(),
    getContainer: () => nativeMap.getContainer(),
    getCenter: () => nativeMap.getCenter(),
    getZoom: () => nativeMap.getZoom(),
    getRenderWorldCopies: () => nativeMap.getRenderWorldCopies(),
    setRenderWorldCopies: (value) => {
      nativeMap.setRenderWorldCopies(value);
      return component;
    },
    resize: () => {
      nativeMap.resize();
      return component;
    },
    fitBounds: (bounds, opts) => {
      nativeMap.fitBounds(bounds, opts);
      return component;
    },
    project: (lngLat) => nativeMap.project(lngLat),
    stop: () => {
      nativeMap.stop();
      return component;
    },
    flyTo: (opts) => {
      nativeMap.flyTo(opts);
      return component;
    },
    jumpTo: (opts) => {
      nativeMap.jumpTo(opts);
      return component;
    },
    keyboard: {
      disable: () => nativeMap.keyboard.disable(),
      enable: () => nativeMap.keyboard.enable(),
    },
    on: (event, handler) => {
      nativeMap.on(event, handler);
      return component;
    },
    off: (event, handler) => {
      nativeMap.off(event, handler);
      return component;
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      clearFallbackTimer();
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer);
        readyTimer = null;
      }
      disconnectTheme();
      canvas.removeEventListener('mouseleave', handleMouseLeave);
      nativeMap.remove();
    },
  };

  return component;
}
