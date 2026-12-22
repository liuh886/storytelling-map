import { createStore, syncView, viewUrl, parseStack } from './state.js';
import { setupCityCard } from './cards/city-card.js';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { createLayerLoader } from './deferred.js';
import { Map as MapLibreMap, addProtocol, addProjection, setWorkerUrl, importScriptInWorkers } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { byId, uiText, applyTheme, iconMarkup } from './ui.js';
import { isGraticuleLayer, panelLayerList, renderLegend } from './chrome/layers-panel.js';
import { setupSourceCard } from './chrome/source-card.js';
import { renderText } from './chrome/text.js';
import { buildStyle, ensureShapeImage, addPolygonLayers, addLineLayers, addSymbolLayers, addRasterLayer, refreshRasterProjection, createRasterLoader, addChoroplethLayers } from './map-layers.js';
import { createBubbleController, addBubbleLayers, updateClusterLabels } from './overlays/bubbles.js';
import { setupLabels } from './overlays/labels.js';
import { setupTooltips } from './overlays/tooltips.js';
import { createFlowController } from './overlays/flows.js';
import { setupMapChrome } from './chrome/controls.js';
import { PROJECTIONS, mapLibreProjectionType, projectionById, supportsBasemap, registerCustomProjections } from './projections.js';

/* --------------------------------------------------------------- boot */

async function boot() {
  const bootUrl = window.__ATLAS_BOOT__ || './data/map.json';
  const response = await fetch(bootUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`无法载入地图数据（${response.status}）`);
  const doc = await response.json();
  // Multi-map releases share content-addressed layer files. Standalone builds
  // keep their initially visible layers inline and need no extra round trips.
  await Promise.all(doc.layers.filter(layer => layer.initialUrl).map(async layer => {
    const result = await fetch(layer.initialUrl, { signal: AbortSignal.timeout(45000) });
    if (!result.ok) throw new Error(layer.id + ' HTTP ' + result.status);
    layer.data = await result.json();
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
    getSettings: () => ({
      projection: state.projection,
      style: state.style,
      graticule: state.graticule,
      northArrow: state.northArrow,
      scaleBar: state.scaleBar,
      coordinates: state.coordinates,
    }),
  };
  applyTheme(doc.theme.tokens);
  document.documentElement.dataset.theme = state.style;
  document.documentElement.dataset.style = state.style;
  document.documentElement.dataset.projection = state.projection;
  const appEl = byId('atlas-app');
  if (appEl) appEl.dataset.legendPosition = doc.spec.legend?.position || 'bottom-left';

  const workers = window.__ATLAS_WORKERS__;
  setWorkerUrl(new URL(workers.map, document.baseURI).href);
  registerCustomProjections(addProjection);
  try {
    await importScriptInWorkers(new URL(workers.projection, document.baseURI).href);
  } catch (error) {
    console.warn('[atlas] projection worker failed to load; extra projections will be unavailable', error);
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

  if (doc.basemap?.mode === 'pmtiles') {
    const protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }

  const labelsHost = document.createElement('div');
  labelsHost.className = 'atlas-cluster-labels';
  labelsHost.setAttribute('aria-hidden', 'true');
  byId('atlas-map').appendChild(labelsHost);

  await new Promise((resolve, reject) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    map.once('load', done);
    map.once('error', (event) => {
      if (settled) return;
      settled = true;
      reject(new Error(event && event.error ? event.error.message : '地图样式载入失败'));
    });
    setTimeout(done, 12000);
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
  const ctx = {
    tooltipLayers: [],
    tooltipRoot: null,
    bubbleControllers: [],
    flowControllers: [],
    rasterLayers: [],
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
  for (const layer of doc.layers) {
    if (layer.recipe === 'choropleth') addChoroplethLayers(map, layer, ctx);
    else if (layer.recipe === 'polygons') addPolygonLayers(map, layer, ctx);
    else if (layer.recipe === 'lines') {
      addLineLayers(map, layer, ctx);
      if (layer.animation?.type === 'flow') {
        ctx.flowControllers.push(createFlowController(map, layer, ctx));
      }
    }
    else if (layer.recipe === 'symbols') addSymbolLayers(map, layer, ctx);
    else if (layer.recipe === 'raster') addRasterLayer(map, layer, ctx, state);
    else if (layer.recipe === 'labels') continue;
    else if (layer.recipe === 'bubble-cluster') {
      ctx.bubbleControllers.push(createBubbleController(map, layer, () => activeTokens));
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
    refreshBubbles = () => {
      for (const controller of ctx.bubbleControllers) {
        const visible = state.visibility[controller.layer.id] !== false;
        controller.clusters = visible ? controller.computeClusters() : [];
        updateClusterLabels(controller, labelsHost, map, visible);
        const source = map.getSource(`atlas-src-bubble-${controller.layer.id}`);
        if (!source || typeof source.setData !== 'function') continue;
        const features = controller.clusters.map((cluster, index) => {
          const single = cluster.count === 1 ? cluster.items[0] : null;
          const props = single?.properties || {};
          const alpha = (cluster.fillColor[3] ?? 255) / 255;
          return {
            type: 'Feature',
            id: index,
            geometry: { type: 'Point', coordinates: cluster.position },
            properties: {
              radiusPx: cluster.radiusPx,
              color: `rgba(${cluster.fillColor[0]},${cluster.fillColor[1]},${cluster.fillColor[2]},${alpha.toFixed(3)})`,
              strokeColor: activeTokens.surface || '#ffffff',
              clusterCount: cluster.count,
              name: single ? props.name || single.label || '' : '',
              name_en: single ? props.name_en || single.label || '' : '',
              label: cluster.label || '',
              layerId: controller.layer.id,
            },
          };
        });
        source.setData({ type: 'FeatureCollection', features });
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
    map.on('move', schedule);
    map.on('zoom', schedule);
    map.on('resize', schedule);
    map.on('moveend', schedule);
    refreshBubbles();
  }

  setupLabels(map, doc, ctx, state);
  setupTooltips(map, ctx, state, doc);

  const updateLegendState = (layerId, visible) => {
    const section = byId('atlas-legend')?.querySelector(`.atlas-legend-section[data-layer-id="${layerId}"]`);
    if (section) section.classList.toggle('is-off', !visible);
    const row = byId('atlas-legend')?.querySelector(`.atlas-layer-row[data-layer-id="${layerId}"]`);
    if (row) row.classList.toggle('is-off', !visible);
    for (const toggle of document.querySelectorAll(`input[data-layer-toggle="${layerId}"]`)) {
      toggle.checked = visible;
    }
  };

  const loader = createLayerLoader(doc.layers, map, state);
  const rasterLoader = createRasterLoader(map, ctx, () => state.projection);
  const waitLayers = () => Promise.all([loader.wait(), rasterLoader.wait()]);
  window.__atlas.whenLayersReady = waitLayers;
  window.__atlas.ensureLayer = async (layerId) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer) return null;
    if (layer.dataUrl) await loader.ensure(layer);
    else if (layer.recipe === 'raster' && rasterLoader.isDeferred(layerId)) await rasterLoader.ensure(layer);
    return layer.data;
  };
  window.__atlas.getLayerData = (layerId) => doc.layers.find((item) => item.id === layerId)?.data ?? null;
  const setLayerVisibility = (layerId, visible) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer) return false;
    const next = Boolean(visible);
    if (isGraticuleLayer(layer) && next !== state.graticule && chrome) return chrome.setGraticule(next);
    dispatch('visibility', { id: layerId, visible: next });
    applyVisibility(layerId, next);
    updateLegendState(layerId, next);
    const row = () => document.querySelector(`.atlas-layer-row[data-layer-id="${layerId}"]`);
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
    if (next && layer.dataUrl) {
      loadDeferred(loader.ensure(layer).then(() => flowFor(layerId)?.rebuild()));
    } else if (next && layer.recipe === 'raster' && rasterLoader.isDeferred(layerId)) {
      loadDeferred(rasterLoader.ensure(layer));
    }
    flowFor(layerId)?.setVisible(next);
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  };
  window.__atlas.setLayerVisibility = setLayerVisibility;

  function applyLayerOrder(nextIds) {
    if (!dispatch('layerOrder', nextIds)) return false;
    const flat = [];
    for (const layer of doc.layers) {
      for (const mlId of bindings.get(layer.id) || []) flat.push(mlId);
    }
    for (const mlId of flat) {
      if (map.getLayer(mlId)) map.moveLayer(mlId);
    }
    if (map.getLayer('atlas-graticule-dynamic')) map.moveLayer('atlas-graticule-dynamic');
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    return true;
  }

  function renderPanel(meta = {}) {
    if (!byId('atlas-legend')) return;
    renderLegend(doc, setLayerVisibility, state.locale, state.defaultLocale, {
      activeTab: state.tab,
      getVisibility: (layerId) => state.visibility[layerId] !== false,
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
          `.atlas-layer-row[data-layer-id="${meta.focusLayerId}"] .atlas-layer-drag`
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

  function notifyParentStyle() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-style', styleId: state.style, specId: doc.spec.id }, '*');
      } catch {
        /* ignore */
      }
    }
  }

  function notifyParentReady() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-ready', locale: state.locale, styleId: state.style, specId: doc.spec.id }, '*');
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
          map.setPaintProperty(lineId, 'line-opacity', group.opacity);
        });
      } else if (layer.recipe === 'symbols') {
        (layer.render.groups || []).forEach((group, gi) => {
          const iconKey = `atlas-icon-${layer.id}-${gi}`;
          if (map.hasImage(iconKey)) map.removeImage(iconKey);
          ensureShapeImage(map, iconKey, group);
          const symbolId = `atlas-symbol-${layer.id}-${gi}`;
          if (map.getLayer(symbolId)) map.setPaintProperty(symbolId, 'icon-opacity', group.opacity ?? 1);
        });
        map.triggerRepaint();
      } else if (layer.recipe === 'choropleth') {
        const outlineId = `atlas-outline-${layer.id}`;
        if (map.getLayer(outlineId)) {
          map.setPaintProperty(outlineId, 'line-color', layer.render.strokeColor);
          map.setPaintProperty(outlineId, 'line-width', layer.render.strokeWidth);
          map.setPaintProperty(outlineId, 'line-opacity', 0.85);
        }
        if (variant.noDataColor && layer.data?.features) {
          let changedFeatures = false;
          for (const feature of layer.data.features) {
            const props = feature?.properties;
            if (props && props.__atlas_class === -1 && props.__atlas_color !== variant.noDataColor) {
              props.__atlas_color = variant.noDataColor;
              changedFeatures = true;
            }
          }
          const source = map.getSource(`atlas-src-${layer.id}`);
          if (changedFeatures && source && typeof source.setData === 'function') source.setData(layer.data);
        }
      }
    }

    renderPanel();
    for (const layer of doc.layers) {
      if (state.visibility[layer.id] === false) updateLegendState(layer.id, false);
    }
    if (refreshBubbles) refreshBubbles();
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
    if (chrome) chrome.onStyleChanged(styleId, opts);
    if (changed && !opts.silent) notifyParentStyle();
    return true;
  }
  window.__atlas.setStyle = setStyle;

  function applyLocaleUi() {
    renderText(doc, state.locale, state.defaultLocale);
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
    if (ctx.updateLabels) ctx.updateLabels();
    if (ctx.hideTooltip) ctx.hideTooltip();
  }

  function notifyParentLocale() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ type: 'atlas-locale', locale: state.locale, specId: doc.spec.id }, '*');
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
    if (window.parent === window || event.source !== window.parent) return;
    const data = event.data;
    if (data && data.type === 'atlas-set-locale' && typeof data.locale === 'string') {
      setLocale(data.locale);
    } else if (data && data.type === 'atlas-set-style' && typeof data.styleId === 'string') {
      setStyle(data.styleId);
    } else if (data && data.type === 'atlas-set-projection' && typeof data.projection === 'string') {
      if (chrome) chrome.setProjection(data.projection);
    }
  });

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
    refreshRaster: (projectionId) => refreshRasterProjection(map, ctx, projectionId),
    refreshBubbles: refreshBubbles ? () => refreshBubbles() : null,
    updateLabels: ctx.updateLabels || null,
  });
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
  cityCard = setupCityCard(map, doc, state, bindings, {
    uiText, iconMarkup,
    onClose: () => dispatch('activeCard', null),
    onOpen: (entry) => {
      const config = doc.infoCard || doc.cityCard;
      dispatch('activeCard', entry[config.matchField] ?? entry.name ?? null);
      if (chrome) chrome.setPanelOpen(false, { focus: false });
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

  const attributionNote = doc.basemap?.attribution || '';
  if (attributionNote) {
    const existing = byId('atlas-source');
    if (existing && !existing.textContent.includes(attributionNote)) {
      existing.textContent = `${existing.textContent} · 底图：${attributionNote}`;
    }
  }

  await waitLayers().catch(() => { /* Failed optional layers reset their own toggle. */ });
  const loading = byId('atlas-loading');
  if (loading) loading.remove();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  document.documentElement.dataset.ready = 'true';
  window.__atlas.ready = true;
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
