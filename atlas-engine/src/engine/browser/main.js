import { createStore, syncView, viewUrl, parseStack } from './state.js';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { createLayerLoader, fetchWithTimeout } from './deferred.js';
import { isColumnarPayload, decodeColumnarPoints } from './columnar.js';
import { Map as MapLibreMap, addProtocol, addProjection, setWorkerUrl, importScriptInWorkers } from 'maplibre-gl';
import { byId, uiText, applyTheme, iconMarkup } from './ui.js';
import { isGraticuleLayer, panelLayerList, renderLegend } from './chrome/layers-panel.js';
import { setupSourceCard } from './chrome/source-card.js';
import { renderText } from './chrome/text.js';
import { buildStyle, ensureShapeImage, iconSignature, symbolOpacityExpression, choroplethFillColor, addPolygonLayers, addLineLayers, addSymbolLayers, addRasterLayer, refreshRasterProjection, createRasterLoader, addChoroplethLayers } from './map-layers.js';
import { createBubbleController, addBubbleLayers, updateClusterLabels } from './overlays/bubbles.js';
import { setupLabels } from './overlays/labels.js';
import { setupTooltips } from './overlays/tooltips.js';
import { createFlowController } from './overlays/flows.js';
import { createSeascapeController } from './overlays/seascape.js';
import { createIsobathOverlayController, parseCustomIsobaths, formatCustomIsobathsParam } from './overlays/isobath-labels.js';
import { createUserPolygonsController } from './overlays/user-polygons.js';
import { setupMapChrome } from './chrome/controls.js';
import { setupSearchBox } from './chrome/search-box.js';
import { PROJECTIONS, mapLibreProjectionType, projectionById, supportsBasemap, registerCustomProjections } from './projections.js';

/* --------------------------------------------------------------- boot */

async function boot() {
  const escAttr = (value) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : String(value));
  const bootUrl = window.__ATLAS_BOOT__ || './data/map.json';
  const response = await fetch(bootUrl);
  if (!response.ok) throw new Error(`无法载入地图数据（${response.status}）`);
  const doc = await response.json();
  // Multi-map releases share content-addressed layer files. Standalone builds
  // keep their initially visible layers inline and need no extra round trips.
  await Promise.all(doc.layers.filter(layer => layer.initialUrl).map(async layer => {
    const result = await fetchWithTimeout(layer.initialUrl, 45000);
    if (!result.ok) throw new Error(layer.id + ' HTTP ' + result.status);
    const raw = await result.json();
    layer.data = isColumnarPayload(raw) ? decodeColumnarPoints(raw) : raw;
  }));
  const i18n = doc.spec.i18n || {};
  const locales = Array.isArray(i18n.locales) && i18n.locales.length ? [...i18n.locales] : ['zh'];
  const defaultLocale = locales.includes(i18n.default) ? i18n.default : locales[0];
  const searchParams = new URLSearchParams(window.location.search);
  const requestedLang = searchParams.get('lang');
  const initialLocale = requestedLang && locales.includes(requestedLang) ? requestedLang : defaultLocale;
  const styleOptions = Array.isArray(doc.theme?.options) ? doc.theme.options : [];
  const defaultStyleId = doc.theme?.defaultStyle || doc.theme?.name || (styleOptions[0] && styleOptions[0].id) || 'neutral';
  const requestedStyle = searchParams.get('style');
  const boolParam = (name, fallback) => {
    const raw = searchParams.get(name);
    if (raw === null) return fallback;
    if (/^(1|true|on|yes)$/i.test(raw)) return true;
    if (/^(0|false|off|no)$/i.test(raw)) return false;
    return fallback;
  };
  const PROJECTION_IDS = PROJECTIONS.map((item) => item.id);
  const normalizeProjection = (value) => {
    if (PROJECTION_IDS.includes(value)) return value;
    const byType = PROJECTIONS.find((item) => item.mapLibre === value);
    return byType ? byType.id : null;
  };
  const specProjection = normalizeProjection(doc.spec.view?.projection) || 'mercator';
  const requestedProjection = normalizeProjection(searchParams.get('projection'));
  const compatible = id => supportsBasemap(projectionById(id), doc.basemap?.mode || 'none');
  // Effective spec default stays independent of a URL override so share links
  // continue to encode non-default projections.
  const effectiveSpecProjection = compatible(specProjection) ? specProjection : 'mercator';
  const initialProjection = compatible(requestedProjection || specProjection)
    ? requestedProjection || specProjection : effectiveSpecProjection;
  const specGraticuleIds = doc.layers
    .filter(isGraticuleLayer)
    .map((layer) => layer.id);
  const specGraticuleDefault = specGraticuleIds.length
    ? doc.layers.filter((layer) => specGraticuleIds.includes(layer.id)).every((layer) => layer.visible !== false)
    : false;
  const layerById = new Map(doc.layers.map(layer => [layer.id, layer]));
  const store = createStore({
    visibility: Object.fromEntries(doc.layers.map(layer => [layer.id, layer.visible !== false])),
    layerOrder: [...layerById.keys()],
    tab: 'layers',
    sourceCollapsed: false,
    settingsOpen: false,
    activeCard: null,
    locale: initialLocale,
    defaultLocale,
    locales,
    localeLabels: i18n.labels || {},
    style: defaultStyleId,
    projection: initialProjection,
    graticule: boolParam('graticule', specGraticuleDefault),
    northArrow: boolParam('compass', true),
    scaleBar: boolParam('scale', true),
    coordinates: boolParam('coords', false),
    seascape: boolParam('seascape', Boolean(doc.spec.basemap?.seascape)),
    isobaths: formatCustomIsobathsParam(searchParams.get('isobaths') || doc.spec.bathymetry?.customIsobaths || ''),
  });
  const { state, dispatch } = store;
  const sharedStack = parseStack(searchParams.get('layers'), state.layerOrder);
  let ordered = Object.freeze([...doc.layers]);
  Object.defineProperty(doc, 'layers', { get: () => ordered });
  store.subscribe((next, previous, key) => {
    if (key === 'layerOrder') ordered = Object.freeze(next.layerOrder.map(id => layerById.get(id)));
  });
  const defaults = {
    locale: defaultLocale,
    projection: effectiveSpecProjection,
    style: defaultStyleId,
    graticule: specGraticuleDefault,
    northArrow: true,
    scaleBar: true,
    coordinates: false,
    seascape: Boolean(doc.spec.basemap?.seascape),
    isobaths: formatCustomIsobathsParam(doc.spec.bathymetry?.customIsobaths || ''),
  };
  let activeTokens = { ...(doc.theme?.tokens || {}) };

  window.__atlas = {
    ready: false,
    getState: store.getState,
    getShareUrl: () => viewUrl(window.location.href, state, defaults, true).href,
    doc,
    map: null,
    overlay: null,
    setLayerVisibility: null,
    getLayerVisibility: () => ({ ...state.visibility }),
    setLocale: null,
    getLocale: () => state.locale,
    getLocales: () => [...state.locales],
    setStyle: null,
    getStyle: () => state.style,
    getStyles: () => styleOptions.map((option) => ({ id: option.id, title: option.title })),
    setProjection: null,
    getProjection: () => state.projection,
    getProjections: () => [...PROJECTION_IDS],
    setGraticule: null,
    getGraticule: () => state.graticule,
    setFlowTime: null,
    getWindyState: () => null,
    setWindSource: () => false,
    probeWeather: () => null,
    setSeascape: null,
    getSeascape: () => state.seascape,
    setCustomIsobaths: null,
    getCustomIsobaths: () => parseCustomIsobaths(state.isobaths),
    importPolygon: null,
    getUserPolygons: () => [],
    removeUserPolygon: () => false,
    clearUserPolygons: () => {},
    getSettings: () => ({
      projection: state.projection,
      style: state.style,
      graticule: state.graticule,
      northArrow: state.northArrow,
      scaleBar: state.scaleBar,
      coordinates: state.coordinates,
      seascape: state.seascape,
      isobaths: parseCustomIsobaths(state.isobaths),
    }),
  };
  applyTheme(doc.theme.tokens);
  document.documentElement.dataset.theme = state.style;
  document.documentElement.dataset.style = state.style;
  document.documentElement.dataset.projection = state.projection;
  const appEl = byId('atlas-app');
  if (appEl) appEl.dataset.legendPosition = doc.spec.legend?.position || 'bottom-left';

  const workers = window.__ATLAS_WORKERS__;
  if (workers?.map) {
    setWorkerUrl(new URL(workers.map, document.baseURI).href);
  }
  registerCustomProjections(addProjection);
  if (workers?.projection) {
    try {
      await importScriptInWorkers(new URL(workers.projection, document.baseURI).href);
    } catch (error) {
      console.warn('[atlas] projection worker failed to load; extra projections will be unavailable', error);
    }
  }
  // Register pmtiles protocol before creating the map so initial style requests resolve.
  if (doc.basemap?.mode === 'pmtiles') {
    const { Protocol } = await import('pmtiles');
    const protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }
  const map = new MapLibreMap({
    container: 'atlas-map',
    style: buildStyle(doc, 'mercator'),
    center: doc.spec.view.center,
    zoom: doc.spec.view.zoom,
    minZoom: doc.spec.view.minZoom ?? 0,
    maxZoom: doc.spec.view.maxZoom ?? 22,
    pitch: doc.spec.view.pitch ?? 0,
    bearing: doc.spec.view.bearing ?? 0,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    antialias: true,
    fadeDuration: 0,
  });
  window.__atlas.map = map;

  const labelsHost = document.createElement('div');
  labelsHost.className = 'atlas-cluster-labels';
  labelsHost.setAttribute('aria-hidden', 'true');
  byId('atlas-map').appendChild(labelsHost);

  await new Promise((resolve, reject) => {
    let settled = false;
    const onLoad = () => {
      if (settled) return;
      settled = true;
      clearTimeout(bootTimer);
      map.off('error', onError);
      resolve();
    };
    const onError = (event) => {
      if (settled) return;
      // Ignore transient per-source/tile errors so one bad tile does not abort boot.
      if (event?.sourceId) {
        console.warn('[atlas] transient source error during boot', event.sourceId, event.error);
        return;
      }
      settled = true;
      clearTimeout(bootTimer);
      map.off('load', onLoad);
      map.off('error', onError);
      reject(new Error(event && event.error ? event.error.message : '地图样式载入失败'));
    };
    const bootTimer = setTimeout(() => {
      if (settled) return;
      if (typeof map.isStyleLoaded === 'function' && map.isStyleLoaded()) {
        onLoad();
        return;
      }
      settled = true;
      map.off('load', onLoad);
      map.off('error', onError);
      reject(new Error('地图样式载入超时'));
    }, 12000);
    map.once('load', onLoad);
    map.on('error', onError);
  });
  if (state.projection !== 'mercator') {
    map.setProjection({ type: mapLibreProjectionType(state.projection) });
  }

  if (doc.spec.view.fit === 'bounds' && Array.isArray(doc.spec.view.bounds)) {
    const [west, south, east, north] = doc.spec.view.bounds;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 0, duration: 0, maxZoom: doc.spec.view.maxZoom }
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  const bindings = new Map();
  const iconSignatures = new Map();
  let isobathOverlay = null;
  const ctx = {
    tooltipLayers: [],
    tooltipRoot: null,
    bubbleControllers: [],
    flowControllers: [],
    rasterLayers: [],
    bathymetryControllers: [],
    getStyle: () => state.style,
    getTokens: () => activeTokens,
    getCustomIsobaths: () => parseCustomIsobaths(state.isobaths),
    onBathymetryDecoded: (_layerId, decoded, bounds) => {
      isobathOverlay?.setDemData(decoded, bounds);
    },
    addBinding(layerId, mlId) {
      if (!bindings.has(layerId)) bindings.set(layerId, []);
      bindings.get(layerId).push(mlId);
    },
    addTooltip(mlId, layer) {
      if (Array.isArray(layer.tooltip) && layer.tooltip.length) {
        ctx.tooltipLayers.push({ mlId, layer });
      }
    },
  };

  // Add layers in spec order so stack order is declarative and composable.
  const hasVectorFieldForLayer = (targetDoc, layerId) => {
    const fields = targetDoc?.vectorFields?.fields;
    if (!fields || typeof fields !== 'object') return false;
    if (layerId === 'ocean-wind') {
      return Object.values(fields).some((entry) => entry?.kind === 'wind' && entry?.global?.file);
    }
    if (layerId === 'ocean-currents') {
      return Object.values(fields).some((entry) => entry?.kind === 'currents' && entry?.global?.file);
    }
    return false;
  };
  const hasVectorFields = Boolean(doc.vectorFields?.fields && typeof doc.vectorFields.fields === 'object');
  for (const layer of doc.layers) {
    if (layer.recipe === 'choropleth') addChoroplethLayers(map, layer, ctx, state);
    else if (layer.recipe === 'polygons') addPolygonLayers(map, layer, ctx);
    else if (layer.recipe === 'lines') {
      if (hasVectorFields && hasVectorFieldForLayer(doc, layer.id)) {
        layer.windyManaged = true;
      }
      addLineLayers(map, layer, ctx);
      if (layer.windyManaged) {
        (layer.render?.groups || []).forEach((_group, gi) => {
          const lineId = `atlas-line-${layer.id}-${gi}`;
          if (map.getLayer(lineId)) map.setPaintProperty(lineId, 'line-opacity', 0);
        });
      }
      if (layer.animation?.type === 'flow') {
        ctx.flowControllers.push(createFlowController(map, layer, ctx, () => activeTokens));
      }
    }
    else if (layer.recipe === 'symbols') {
      addSymbolLayers(map, layer, ctx);
      (layer.render.groups || []).forEach((group, gi) => {
        iconSignatures.set(`atlas-icon-${layer.id}-${gi}`, iconSignature(group));
      });
    }
    else if (layer.recipe === 'raster') addRasterLayer(map, layer, ctx, state);
    else if (layer.recipe === 'labels') continue;
    else if (layer.recipe === 'bubble-cluster') {
      ctx.bubbleControllers.push(createBubbleController(map, layer, () => activeTokens, () => state.locale));
      addBubbleLayers(map, layer, ctx);
    }
  }

  const applyVisibility = (layerId, visible) => {
    const ids = bindings.get(layerId) || [];
    for (const mlId of ids) {
      if (map.getLayer(mlId)) map.setLayoutProperty(mlId, 'visibility', visible ? 'visible' : 'none');
    }
  };
  for (const layer of doc.layers) {
    if (state.visibility[layer.id] === false) applyVisibility(layer.id, false);
  }
  for (const flow of ctx.flowControllers) {
    flow.rebuild();
    flow.setVisible(state.visibility[flow.layerId] !== false);
  }

  let refreshBubbles = null;
  if (ctx.bubbleControllers.length) {
    const bubbleSourceIds = new Set(ctx.bubbleControllers.map((controller) => controller.sourceId));
    refreshBubbles = () => {
      for (const controller of ctx.bubbleControllers) {
        const visible = state.visibility[controller.layer.id] !== false;
        updateClusterLabels(controller, labelsHost, map, visible, state.locale);
      }
    };
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        refreshBubbles();
      });
    };
    const onSourceData = (event) => {
      if (event?.sourceId && bubbleSourceIds.has(event.sourceId) && event.isSourceLoaded) {
        schedule();
      }
    };
    map.on('move', schedule);
    map.on('resize', schedule);
    map.on('moveend', schedule);
    map.on('sourcedata', onSourceData);
    refreshBubbles();
  }

  setupLabels(map, doc, ctx, state);
  setupTooltips(map, ctx, state, doc);

  const windyController = hasVectorFields
    ? (await import('./overlays/windy-field.js')).createWindyFieldController(map, doc, state, { getTokens: () => activeTokens })
    : null;
  if (windyController) {
    window.__atlas.getWindyState = () => windyController.getWindyState();
    window.__atlas.setWindSource = (sourceId) => windyController.setWindSource(sourceId);
    window.__atlas.probeWeather = (lon, lat) => windyController.probeWeather(lon, lat);
  }

  const updateLegendState = (layerId, visible) => {
    const escaped = escAttr(layerId);
    const section = byId('atlas-legend')?.querySelector(`.atlas-legend-section[data-layer-id="${escaped}"]`);
    if (section) section.classList.toggle('is-off', !visible);
    const row = byId('atlas-legend')?.querySelector(`.atlas-layer-row[data-layer-id="${escaped}"]`);
    if (row) row.classList.toggle('is-off', !visible);
    for (const toggle of document.querySelectorAll(`input[data-layer-toggle="${escaped}"]`)) {
      toggle.checked = visible;
    }
  };

  const loader = createLayerLoader(doc.layers, map, state);
  const rasterLoader = createRasterLoader(map, ctx, () => state.projection);
  const waitLayers = () => Promise.all([
    loader.wait(),
    rasterLoader.wait(),
    ...(ctx.bathymetryControllers || []).map((ctrl) => ctrl?.whenReady?.()),
    windyController?.whenReady?.(),
  ]);
  window.__atlas.whenLayersReady = waitLayers;
  window.__atlas.ensureLayer = async (layerId) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer) return null;
    if (loader.needsLoad(layer)) await loader.ensure(layer);
    else if (layer.recipe === 'raster' && rasterLoader.isDeferred(layerId)) await rasterLoader.ensure(layer);
    return layer.data;
  };
  window.__atlas.getLayerData = (layerId) => doc.layers.find((item) => item.id === layerId)?.data ?? null;
  window.__atlas.setFlowTime = (t) => {
    for (const flow of ctx.flowControllers) {
      if (typeof flow.setTime === 'function') flow.setTime(t);
    }
    return ctx.flowControllers.length;
  };
  const setLayerVisibility = (layerId, visible) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer) return false;
    const next = Boolean(visible);
    if (isGraticuleLayer(layer) && next !== state.graticule && chrome) return chrome.setGraticule(next);
    dispatch('visibility', { id: layerId, visible: next });
    applyVisibility(layerId, next);
    updateLegendState(layerId, next);
    const row = () => document.querySelector(`.atlas-layer-row[data-layer-id="${escAttr(layerId)}"]`);
    const loadDeferred = (task) => {
      row()?.querySelector('[role="alert"]')?.remove();
      row()?.setAttribute('aria-busy', 'true');
      task.catch((error) => {
        if (!state.visibility[layerId]) return;
        setLayerVisibility(layerId, false);
        const warning = document.createElement('span');
        warning.setAttribute('role', 'alert');
        warning.textContent = state.locale === 'en' ? 'Load failed. Toggle to retry.' : '加载失败，请重新勾选';
        row()?.append(warning);
        console.warn('[atlas]', error);
      }).finally(() => row()?.removeAttribute('aria-busy'));
    };
    const flowFor = (id) => (ctx.flowControllers || []).find((flow) => flow.layerId === id);
    if (next && loader.needsLoad(layer)) {
      loadDeferred(loader.ensure(layer).then(() => flowFor(layerId)?.rebuild()));
    } else if (next && layer.recipe === 'raster' && rasterLoader.isDeferred(layerId)) {
      loadDeferred(rasterLoader.ensure(layer));
    }
    flowFor(layerId)?.setVisible(next);
    windyController?.setLayerVisible(layerId, next);
    if (isobathOverlay) isobathOverlay.setVisible(hasVisibleBathymetry());
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  };
  window.__atlas.setLayerVisibility = setLayerVisibility;

  function firstOverlayBeforeId() {
    for (const layer of doc.layers) {
      if (layer.recipe === 'raster' || isGraticuleLayer(layer)) continue;
      const ids = bindings.get(layer.id) || [];
      const first = ids.find((id) => map.getLayer(id));
      if (first) return first;
    }
    return undefined;
  }

  function hasVisibleBathymetry() {
    return (ctx.bathymetryControllers || []).some((ctrl) => state.visibility[ctrl.layerId] !== false);
  }

  function placeDynamicGraticule() {
    const dynId = 'atlas-graticule-dynamic';
    if (!map.getLayer(dynId)) return;
    const beforeId = firstOverlayBeforeId();
    if (beforeId) map.moveLayer(dynId, beforeId);
    else map.moveLayer(dynId);
  }

  function applyLayerOrder(nextIds) {
    if (!dispatch('layerOrder', nextIds)) return false;
    const flat = [];
    for (const layer of doc.layers) {
      for (const mlId of bindings.get(layer.id) || []) flat.push(mlId);
    }
    for (const mlId of flat) {
      if (map.getLayer(mlId)) map.moveLayer(mlId);
    }
    seascapeController?.reposition();
    isobathOverlay?.reposition();
    placeDynamicGraticule();
    userPolygons?.raiseLayers();
    if (searchBox) searchBox.raiseHighlight();
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  }

  function renderPanel(meta = {}) {
    if (!byId('atlas-legend')) return;
    renderLegend(doc, setLayerVisibility, state.locale, state.defaultLocale, {
      activeTab: state.tab,
      getVisibility: (layerId) => state.visibility[layerId] !== false,
      userPolygons: userPolygons ? userPolygons.list() : [],
      onImportPolygonFile: () => polyImportUi?.openFilePicker(),
      onOpenPolygonPaste: () => polyImportUi?.openPasteModal(),
      onUserPolygonToggle: (id, vis) => userPolygons?.setVisible(id, vis),
      onUserPolygonColor: (id, color) => userPolygons?.setColor(id, color),
      onUserPolygonZoom: (id) => userPolygons?.flyTo(id),
      onUserPolygonRemove: (id) => userPolygons?.remove(id),
      onTabChange: (tab) => {
        dispatch('tab', tab);
        renderPanel();
      },
      onReorder: (displayedIds, info) => {
        const listedSet = new Set(panelLayerList(doc).map((layer) => layer.id));
        const fullOrder = doc.layers.map((layer) => layer.id);
        const slots = [];
        fullOrder.forEach((id, index) => {
          if (listedSet.has(id)) slots.push(index);
        });
        if (slots.length !== displayedIds.length) return;
        displayedIds.forEach((id, index) => {
          fullOrder[slots[index]] = id;
        });
        if (applyLayerOrder(fullOrder)) {
          renderPanel({ focusLayerId: info?.focusLayerId || meta.focusLayerId });
        }
      },
    });
    if (meta.focusLayerId) {
      requestAnimationFrame(() => {
        const handle = byId('atlas-legend')?.querySelector(
          `.atlas-layer-row[data-layer-id="${escAttr(meta.focusLayerId)}"] .atlas-layer-drag`
        );
        if (handle) handle.focus({ preventScroll: true });
      });
    }
  }
  window.__atlas.getLayerOrder = () => [...state.layerOrder];
  window.__atlas.setLayerOrder = ids => {
    if (!applyLayerOrder(ids)) return false;
    renderPanel();
    return true;
  };

  const langButtons = [];
  let langSwitch = null;
  let chrome = null;
  let sourceCard = null;
  let cityCard = null;
  let searchBox = null;
  let cityCardPromise = null;
  let seascapeController = null;
  let userPolygons = null;
  let polyImportUi = null;

  function resolveSafeTargetOrigin() {
    try {
      if (window.location.origin && window.location.origin !== 'null') return window.location.origin;
    } catch {
      /* ignore */
    }
    return '*';
  }

  function isAllowedMessageOrigin(event) {
    if (window.parent === window || event.source !== window.parent) return false;
    try {
      const ownOrigin = window.location.origin;
      if (ownOrigin && ownOrigin !== 'null') return event.origin === ownOrigin;
      return !event.origin || event.origin === 'null';
    } catch {
      return false;
    }
  }

  function notifyParentStyle() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-style', styleId: state.style, specId: doc.spec.id }, resolveSafeTargetOrigin());
      } catch {
        /* ignore */
      }
    }
  }

  function notifyParentReady() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-ready', locale: state.locale, styleId: state.style, specId: doc.spec.id }, resolveSafeTargetOrigin());
      } catch {
        /* ignore */
      }
    }
  }

  function setStyle(styleId, opts = {}) {
    const option = styleOptions.find((item) => item.id === styleId);
    if (!option) return false;
    const changed = state.style !== styleId;
    dispatch('style', styleId, opts);
    activeTokens = { ...option.tokens, name: styleId };
    doc.theme.tokens = activeTokens;
    doc.theme.name = styleId;
    applyTheme(activeTokens);
    document.documentElement.dataset.theme = styleId;
    document.documentElement.dataset.style = styleId;

    if (map.getLayer('atlas-bg')) map.setPaintProperty('atlas-bg', 'background-color', activeTokens.sea);
    if (doc.basemap?.mode === 'pmtiles') {
      const basemapPaints = [
        ['atlas-earth', 'fill-color', activeTokens.land],
        ['atlas-landuse', 'fill-color', activeTokens.landuse],
        ['atlas-water', 'fill-color', activeTokens.sea],
        ['atlas-boundaries', 'line-color', activeTokens.boundary],
        ['atlas-roads', 'line-color', activeTokens.street],
      ];
      for (const [id, prop, value] of basemapPaints) {
        if (value && map.getLayer(id)) map.setPaintProperty(id, prop, value);
      }
    }

    for (const layer of doc.layers) {
      const variant = layer.styleVariants && layer.styleVariants[styleId];
      if (!variant) continue;
      layer.render = variant.render;
      if (variant.layerLegend) layer.layerLegend = variant.layerLegend;
      if (layer.recipe === 'polygons') {
        (layer.render.groups || []).forEach((group, gi) => {
          const fillId = `atlas-fill-${layer.id}-${gi}`;
          const outlineId = `atlas-outline-${layer.id}-${gi}`;
          if (map.getLayer(fillId)) {
            map.setPaintProperty(fillId, 'fill-color', group.color);
            map.setPaintProperty(fillId, 'fill-opacity', group.fillOpacity);
          }
          if (map.getLayer(outlineId)) {
            map.setPaintProperty(outlineId, 'line-color', group.strokeColor);
            map.setPaintProperty(outlineId, 'line-width', group.strokeWidth);
            map.setPaintProperty(outlineId, 'line-opacity', group.strokeOpacity);
          }
        });
      } else if (layer.recipe === 'lines') {
        (layer.render.groups || []).forEach((group, gi) => {
          const lineId = `atlas-line-${layer.id}-${gi}`;
          if (!map.getLayer(lineId)) return;
          map.setPaintProperty(lineId, 'line-color', group.color);
          map.setPaintProperty(lineId, 'line-width', group.width);
          map.setPaintProperty(lineId, 'line-opacity', layer.windyManaged ? 0 : group.opacity);
        });
      } else if (layer.recipe === 'symbols') {
        let iconsChanged = false;
        (layer.render.groups || []).forEach((group, gi) => {
          const iconKey = `atlas-icon-${layer.id}-${gi}`;
          const nextSig = iconSignature(group);
          if (iconSignatures.get(iconKey) !== nextSig) {
            if (map.hasImage(iconKey)) map.removeImage(iconKey);
            ensureShapeImage(map, iconKey, group);
            iconSignatures.set(iconKey, nextSig);
            iconsChanged = true;
          }
          const symbolId = `atlas-symbol-${layer.id}-${gi}`;
          if (map.getLayer(symbolId)) {
            map.setPaintProperty(symbolId, 'icon-opacity', symbolOpacityExpression(layer, group));
          }
        });
        if (iconsChanged) map.triggerRepaint();
      } else if (layer.recipe === 'choropleth') {
        const fillId = `atlas-fill-${layer.id}`;
        const outlineId = `atlas-outline-${layer.id}`;
        if (map.getLayer(outlineId)) {
          map.setPaintProperty(outlineId, 'line-color', layer.render.strokeColor);
          map.setPaintProperty(outlineId, 'line-width', layer.render.strokeWidth);
          map.setPaintProperty(outlineId, 'line-opacity', 0.85);
        }
        const noDataColor = variant.noDataColor || layer.layerLegend?.noDataColor || null;
        if (map.getLayer(fillId)) {
          map.setPaintProperty(fillId, 'fill-color', choroplethFillColor(noDataColor));
        }
      }
    }

    for (const ctrl of ctx.bathymetryControllers || []) {
      if (typeof ctrl?.setStyle === 'function') ctrl.setStyle(styleId);
    }
    seascapeController?.setStyle(styleId);
    isobathOverlay?.setStyle(styleId);
    userPolygons?.onStyleChanged();
    for (const flow of ctx.flowControllers) {
      if (typeof flow.redraw === 'function') flow.redraw();
    }
    windyController?.setStyle();
    for (const controller of ctx.bubbleControllers) {
      if (typeof controller.invalidate === 'function') controller.invalidate();
    }
    renderPanel();
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
    if (chrome) chrome.onStyleChanged(styleId, opts);
    if (searchBox) searchBox.onStyleChanged();
    if (changed && !opts.silent) notifyParentStyle();
    return true;
  }
  window.__atlas.setStyle = setStyle;

  function getExtraAttributions() {
    const extras = [];
    if (seascapeController?.isActive?.()) {
      const attr = seascapeController.getAttribution?.();
      if (attr) extras.push(attr);
    }
    return extras;
  }

  function applyLocaleUi() {
    renderText(doc, state.locale, state.defaultLocale, getExtraAttributions());
    renderPanel();
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    for (const button of langButtons) {
      const active = button.dataset.locale === state.locale;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (langSwitch) langSwitch.setAttribute('aria-label', uiText(state.locale, 'langGroup'));
    if (sourceCard) sourceCard.updateText(state.locale);
    if (cityCard) cityCard.refresh();
    if (chrome) chrome.updateText();
    if (searchBox) searchBox.updateText();
    polyImportUi?.updateText();
    windyController?.setLocale();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
    if (refreshBubbles) {
      for (const controller of ctx.bubbleControllers) controller.invalidate?.();
      refreshBubbles();
    }
  }

  function notifyParentLocale() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-locale', locale: state.locale, specId: doc.spec.id }, resolveSafeTargetOrigin());
      } catch {
        /* cross-origin embed without postMessage support: ignore */
      }
    }
  }

  function setLocale(locale) {
    if (!state.locales.includes(locale) || locale === state.locale) return false;
    dispatch('locale', locale);
    applyLocaleUi();
    notifyParentLocale();
    return true;
  }
  window.__atlas.setLocale = setLocale;
  window.addEventListener('message', (event) => {
    if (!isAllowedMessageOrigin(event)) return;
    const data = event.data;
    if (data && data.type === 'atlas-set-locale' && typeof data.locale === 'string') {
      setLocale(data.locale);
    } else if (data && data.type === 'atlas-set-style' && typeof data.styleId === 'string') {
      setStyle(data.styleId);
    } else if (data && data.type === 'atlas-set-projection' && typeof data.projection === 'string') {
      if (chrome) chrome.setProjection(data.projection);
    }
  });

  function refreshSourceAttribution() {
    renderText(doc, state.locale, state.defaultLocale, getExtraAttributions());
  }

  seascapeController = createSeascapeController(map, {
    initialEnabled: state.seascape,
    initialStyle: state.style,
    initialProjection: state.projection,
    initialCustomDepths: parseCustomIsobaths(state.isobaths),
    getBeforeId: firstOverlayBeforeId,
    onStatusChange: (status) => {
      refreshSourceAttribution();
      chrome?.syncSeascapeUi?.(status);
    },
  });

  isobathOverlay = createIsobathOverlayController(map, {
    initialStyle: state.style,
    initialProjection: state.projection,
    initialDepths: parseCustomIsobaths(state.isobaths),
    initialVisible: hasVisibleBathymetry(),
    getBeforeId: firstOverlayBeforeId,
  });
  for (const ctrl of ctx.bathymetryControllers || []) {
    const existingDem = ctrl?.getLastDecoded?.();
    if (existingDem?.decoded && existingDem?.bounds) {
      isobathOverlay.setDemData(existingDem.decoded, existingDem.bounds);
    }
  }

  function setSeascape(enabled, opts = {}) {
    const next = Boolean(enabled);
    dispatch('seascape', next, opts);
    const res = seascapeController.setEnabled(next);
    refreshSourceAttribution();
    chrome?.syncSeascapeUi?.(res);
    chrome?.renderIsobathControls?.();
    return Boolean(res?.active);
  }

  function setCustomIsobaths(depths, opts = {}) {
    const parsed = parseCustomIsobaths(depths);
    const canonical = formatCustomIsobathsParam(parsed);
    dispatch('isobaths', canonical, opts);
    for (const ctrl of ctx.bathymetryControllers || []) {
      ctrl?.setCustomIsobaths?.(parsed);
    }
    isobathOverlay.setDepths(parsed);
    seascapeController.setCustomIsobaths(parsed);
    chrome?.renderIsobathControls?.();
    return parsed;
  }

  userPolygons = createUserPolygonsController(map, {
    getLocale: () => state.locale,
    getStyle: () => state.style,
    onChange: () => {
      userPolygons.raiseLayers();
      searchBox?.raiseHighlight?.();
      renderPanel();
    },
  });

  function setupPolygonImportUi() {
    const host = byId('atlas-app') || document.body;
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.geojson,.json,.kml,.wkt,.txt';
    fileInput.multiple = true;
    fileInput.hidden = true;
    host.appendChild(fileInput);

    const dropzone = document.createElement('div');
    dropzone.id = 'atlas-poly-dropzone';
    dropzone.className = 'atlas-poly-dropzone';
    dropzone.hidden = true;
    host.appendChild(dropzone);

    const backdrop = document.createElement('div');
    backdrop.id = 'atlas-poly-modal';
    backdrop.className = 'atlas-poly-modal-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="atlas-poly-modal">
        <h3 data-poly-title></h3>
        <p data-poly-hint></p>
        <textarea data-poly-input spellcheck="false"></textarea>
        <div class="atlas-poly-modal-err" data-poly-err role="alert"></div>
        <div class="atlas-poly-modal-actions">
          <button type="button" class="atlas-poly-import-btn is-secondary" data-poly-cancel></button>
          <button type="button" class="atlas-poly-import-btn" data-poly-confirm></button>
        </div>
      </div>`;
    host.appendChild(backdrop);

    const titleEl = backdrop.querySelector('[data-poly-title]');
    const hintEl = backdrop.querySelector('[data-poly-hint]');
    const textarea = backdrop.querySelector('[data-poly-input]');
    const errEl = backdrop.querySelector('[data-poly-err]');
    const cancelBtn = backdrop.querySelector('[data-poly-cancel]');
    const confirmBtn = backdrop.querySelector('[data-poly-confirm]');

    function updateText() {
      dropzone.textContent = uiText(state.locale, 'importPolygonDropHint');
      titleEl.textContent = uiText(state.locale, 'importPolygonModalTitle');
      hintEl.textContent = uiText(state.locale, 'importPolygonModalHint');
      textarea.placeholder = uiText(state.locale, 'importPolygonModalPlaceholder');
      cancelBtn.textContent = uiText(state.locale, 'importPolygonCancel');
      confirmBtn.textContent = uiText(state.locale, 'importPolygonConfirm');
    }

    const MAX_POLYGON_FILE_BYTES = 10 * 1024 * 1024;
    const ALLOWED_POLYGON_EXT_RE = /\.(geojson|json|kml|wkt|txt)$/i;

    function showImportNotice(message) {
      updateText();
      errEl.textContent = message;
      backdrop.hidden = false;
    }

    async function handleFiles(fileList) {
      const errors = [];
      for (const file of Array.from(fileList || [])) {
        try {
          if (file?.name && !ALLOWED_POLYGON_EXT_RE.test(file.name)) {
            errors.push(`${file.name}: unsupported file type`);
            continue;
          }
          if (Number(file?.size) > MAX_POLYGON_FILE_BYTES) {
            errors.push(`${file.name}: file exceeds 10 MB limit`);
            continue;
          }
          const text = await file.text();
          const added = userPolygons.importInput(text, { name: file.name, fit: true });
          if (!added) errors.push(`${file.name}: ${uiText(state.locale, 'importPolygonError')}`);
        } catch (err) {
          console.warn('[atlas] polygon file import failed:', file?.name, err);
          errors.push(`${file?.name || 'file'}: ${uiText(state.locale, 'importPolygonError')}`);
        }
      }
      if (errors.length) showImportNotice(errors.join('\n'));
    }

    fileInput.addEventListener('change', () => {
      if (fileInput.files?.length) handleFiles(fileInput.files);
      fileInput.value = '';
    });

    let dragDepth = 0;
    host.addEventListener('dragenter', (event) => {
      if (!event.dataTransfer?.types?.includes('Files')) return;
      event.preventDefault();
      dragDepth += 1;
      dropzone.hidden = false;
    });
    host.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types?.includes('Files')) return;
      event.preventDefault();
    });
    host.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropzone.hidden = true;
    });
    host.addEventListener('drop', (event) => {
      if (!event.dataTransfer?.files?.length) return;
      event.preventDefault();
      dragDepth = 0;
      dropzone.hidden = true;
      handleFiles(event.dataTransfer.files);
    });

    function closePasteModal() {
      backdrop.hidden = true;
      errEl.textContent = '';
    }
    function openPasteModal() {
      updateText();
      errEl.textContent = '';
      backdrop.hidden = false;
      textarea.focus();
    }
    cancelBtn.addEventListener('click', closePasteModal);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closePasteModal();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !backdrop.hidden) closePasteModal();
    });
    confirmBtn.addEventListener('click', () => {
      const added = userPolygons.importInput(textarea.value, { fit: true });
      if (!added) {
        errEl.textContent = uiText(state.locale, 'importPolygonError');
        return;
      }
      textarea.value = '';
      closePasteModal();
    });

    updateText();
    return {
      openFilePicker: () => fileInput.click(),
      openPasteModal,
      updateText,
    };
  }
  polyImportUi = setupPolygonImportUi();

  window.__atlas.setSeascape = setSeascape;
  window.__atlas.setCustomIsobaths = setCustomIsobaths;
  window.__atlas.importPolygon = (input, opts) => userPolygons.importInput(input, opts);
  window.__atlas.getUserPolygons = () => userPolygons.list();
  window.__atlas.removeUserPolygon = (id) => userPolygons.remove(id);
  window.__atlas.clearUserPolygons = () => userPolygons.clear();

  chrome = setupMapChrome({
    dispatch,
    map,
    doc,
    state,
    defaults,
    specGraticuleIds,
    styleOptions,
    getTokens: () => activeTokens,
    onStyle: (styleId, opts) => setStyle(styleId, opts),
    onLayerVisibility: setLayerVisibility,
    onSeascapeChange: setSeascape,
    onCustomIsobathsChange: setCustomIsobaths,
    getCustomIsobaths: () => parseCustomIsobaths(state.isobaths),
    hasBathymetry: (ctx.bathymetryControllers || []).length > 0,
    refreshRaster: (projectionId) => {
      refreshRasterProjection(map, ctx, projectionId);
      seascapeController.setProjection(projectionId);
      isobathOverlay.setProjection(projectionId);
      windyController?.setProjection(projectionId);
    },
    refreshBubbles: refreshBubbles ? () => refreshBubbles() : null,
    updateLabels: ctx.updateLabels || null,
  });
  seascapeController.reposition();
  isobathOverlay.reposition();
  placeDynamicGraticule();
  if (chrome) {
    window.__atlas.setProjection = chrome.setProjection;
    window.__atlas.setGraticule = chrome.setGraticule;
    window.__atlas.setNorthArrow = chrome.setNorthArrow;
    window.__atlas.setScaleBar = chrome.setScaleBar;
    window.__atlas.setCoordinates = chrome.setCoordinates;
    window.__atlas.openSettings = chrome.setPanelOpen;
  }
  sourceCard = setupSourceCard(doc, store);
  if (sourceCard) {
    window.__atlas.setSourceExpanded = (expanded) => sourceCard.setExpanded(Boolean(expanded));
    window.__atlas.getSourceExpanded = () => !sourceCard.collapsed;
  }
  const cardSpec = doc.infoCard || doc.cityCard;
  const ensureCityCard = async () => {
    if (cityCard) return cityCard;
    if (!cardSpec) return null;
    if (!cityCardPromise) {
      cityCardPromise = import('./cards/city-card.js').then(({ setupCityCard }) => {
        cityCard = setupCityCard(map, doc, state, bindings, {
          uiText, iconMarkup,
          onClose: () => dispatch('activeCard', null),
          onOpen: (entry) => {
            const config = doc.infoCard || doc.cityCard;
            dispatch('activeCard', entry[config.matchField] ?? entry.name ?? null);
            if (chrome) chrome.setPanelOpen(false, { focus: false });
            if (searchBox) searchBox.onCityCardOpen(entry);
          },
        });
        if (cityCard) {
          window.__atlas.openCityCard = (name) => cityCard.openByName(name);
          window.__atlas.closeCityCard = () => cityCard.close();
          window.__atlas.getOpenCityCard = () => cityCard.activeName;
          window.__atlas.openInfoCard = window.__atlas.openCityCard;
          window.__atlas.closeInfoCard = window.__atlas.closeCityCard;
          window.__atlas.getOpenInfoCard = window.__atlas.getOpenCityCard;
        }
        return cityCard;
      });
    }
    return cityCardPromise;
  };
  if (cardSpec) {
    await ensureCityCard();
  }

  searchBox = setupSearchBox({
    map,
    doc,
    state,
    deferredLoader: loader,
    getTokens: () => activeTokens,
    setLayerVisibility,
    closeSettings: () => chrome?.setPanelOpen(false, { focus: false }),
    getCityCard: () => cityCard,
    ensureCityCard,
  });
  if (searchBox) {
    window.__atlas.openSearch = () => searchBox.open();
    window.__atlas.closeSearch = () => searchBox.close();
    window.__atlas.search = (query, opts) => searchBox.search(query, opts);
    window.__atlas.focusFeature = (layerId, key, opts) => searchBox.focusFeature(layerId, key, opts);
    window.__atlas.clearSearchHighlight = () => searchBox.clearHighlight();
    window.__atlas.getFocusedFeature = () => searchBox.getFocusedFeature();
    store.subscribe((next, _prev, key) => {
      if (key === 'settingsOpen' && next.settingsOpen) searchBox.hideOverlays();
    });
  }

  if (state.locales.length > 1) {
    const titleCard = document.querySelector('.atlas-title-card');
    if (titleCard) {
      titleCard.classList.add('has-lang');
      langSwitch = document.createElement('div');
      langSwitch.className = 'atlas-lang-switch';
      langSwitch.setAttribute('role', 'group');
      langSwitch.setAttribute('aria-label', uiText(state.locale, 'langGroup'));
      for (const code of state.locales) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'atlas-lang-btn';
        button.dataset.locale = code;
        button.textContent = state.localeLabels[code] || (code === 'zh' ? '中' : code === 'en' ? 'EN' : code.toUpperCase());
        button.setAttribute('aria-label', uiText(defaultLocale, 'language', code));
        button.setAttribute('aria-pressed', code === state.locale ? 'true' : 'false');
        button.addEventListener('click', () => setLocale(code));
        langButtons.push(button);
        langSwitch.appendChild(button);
      }
      titleCard.appendChild(langSwitch);
    }
  }

  if (styleOptions.length > 1 && requestedStyle && requestedStyle !== state.style && styleOptions.some((option) => option.id === requestedStyle)) {
    setStyle(requestedStyle, { silent: true });
  }

  if (sharedStack) {
    applyLayerOrder(sharedStack.ids);
    sharedStack.ids.forEach((id, i) => {
      if (!specGraticuleIds.includes(id) && state.visibility[id] !== sharedStack.visible[i]) {
        setLayerVisibility(id, sharedStack.visible[i]);
      }
    });
  }
  syncView(store, defaults, Boolean(sharedStack));
  applyLocaleUi();

  await waitLayers().catch(() => { /* Failed optional layers reset their own toggle. */ });
  const loading = byId('atlas-loading');
  if (loading) loading.remove();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  document.documentElement.dataset.ready = 'true';
  window.__atlas.ready = true;
  if (searchBox) {
    try {
      await searchBox.handleInitialDeepLinks();
    } catch (error) {
      console.warn('[atlas] initial search deep link failed', error);
    }
  }
  notifyParentLocale();
  notifyParentStyle();
  notifyParentReady();
  window.dispatchEvent(new CustomEvent('atlas-ready'));
}

boot().catch((error) => {
  console.error('[atlas] boot failed', error);
  document.documentElement.dataset.ready = 'error';
  const loading = byId('atlas-loading');
  if (loading) {
    loading.textContent = `地图载入失败：${error.message || error}`;
    loading.classList.add('is-error');
  }
  if (window.__atlas) window.__atlas.error = String(error.message || error);
});
