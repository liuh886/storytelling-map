import {
  byId,
  uiText,
  localize,
  pickLocalizedProperty,
  svgNode,
} from '../ui.js';
import { isVisibleOnGlobe } from '../projections.js';
import {
  buildSearchIndex,
  querySearchIndex,
  parseFocusParam,
  formatFocusParam,
  findEntryByFocus,
  resolveResultView,
  normalizeSearchText,
} from '../search-index.js';

const HIGHLIGHT_SOURCE_ID = 'atlas-src-search-highlight';
const HIGHLIGHT_FILL_ID = 'atlas-search-highlight-fill';
const HIGHLIGHT_LINE_ID = 'atlas-search-highlight-line';
const HIGHLIGHT_HALO_ID = 'atlas-search-highlight-halo';
const HIGHLIGHT_POINT_ID = 'atlas-search-highlight-point';
const HIGHLIGHT_LAYER_IDS = Object.freeze([
  HIGHLIGHT_FILL_ID,
  HIGHLIGHT_LINE_ID,
  HIGHLIGHT_HALO_ID,
  HIGHLIGHT_POINT_ID,
]);
const EMPTY_FC = Object.freeze({ type: 'FeatureCollection', features: [] });
const DEFAULT_LIMIT = 40;
const PULSE_PERIOD_MS = 1800;

const INTERNAL_PROP_KEYS = new Set([
  'id',
  'idx',
  'lon',
  'lat',
  'lng',
  'geometry',
  'layerId',
  'radiusPx',
  'color',
  'label',
  'clusterCount',
  'point_count',
  'point_count_abbreviated',
]);

/* --------------------------------------------------------------- helpers */

function createIcon(name, className = 'atlas-icon') {
  const svg = svgNode('svg', {
    class: className,
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  if (name === 'search') {
    svg.append(
      svgNode('circle', { cx: 11, cy: 11, r: 6.8 }),
      svgNode('path', { d: 'm16.2 16.2 4.3 4.3' })
    );
  } else if (name === 'close') {
    svg.appendChild(svgNode('path', { d: 'M5.2 5.2 18.8 18.8M18.8 5.2 5.2 18.8' }));
  } else if (name === 'link') {
    svg.append(
      svgNode('path', { d: 'M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.2 4.7' }),
      svgNode('path', { d: 'M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07l1.63-1.6' })
    );
  } else if (name === 'check') {
    svg.appendChild(svgNode('path', { d: 'M5 12.5 9.5 17 19 7.5' }));
  }
  return svg;
}

function mk(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function reducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(typeof target.closest === 'function' && target.closest('[contenteditable="true"]'));
}

function formatLngLat(center) {
  if (!Array.isArray(center) || center.length < 2) return '';
  const lon = Number(center[0]);
  const lat = Number(center[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return '';
  const fmt = (value, pos, neg) => `${Math.abs(value).toFixed(3)}°${value >= 0 ? pos : neg}`;
  return `${fmt(lon, 'E', 'W')} · ${fmt(lat, 'N', 'S')}`;
}

function appendHighlightedText(container, text, tokens) {
  const source = String(text ?? '');
  if (!source) return;
  const cleanTokens = [...new Set((tokens || []).map((t) => String(t || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  if (!cleanTokens.length) {
    container.appendChild(document.createTextNode(source));
    return;
  }
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(${cleanTokens.map(escapeRegExp).join('|')})`, 'gi');
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) {
      container.appendChild(document.createTextNode(source.slice(lastIndex, match.index)));
    }
    const mark = document.createElement('mark');
    mark.className = 'atlas-search-mark';
    mark.textContent = match[0];
    container.appendChild(mark);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < source.length) {
    container.appendChild(document.createTextNode(source.slice(lastIndex)));
  }
}

function readLayerCount(counts, layerId) {
  if (!counts) return 0;
  if (typeof counts.get === 'function') return Number(counts.get(layerId)) || 0;
  return Number(counts[layerId]) || 0;
}

function normalizeBounds(bounds, center) {
  if (!Array.isArray(bounds) || bounds.length !== 4) return null;
  let [west, south, east, north] = bounds.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  if (south > north) [south, north] = [north, south];
  south = Math.max(-85, Math.min(85, south));
  north = Math.max(-85, Math.min(85, north));
  if (west > east) {
    // Antimeridian crossing encoded as [eastmost, south, westmost, north].
    east += 360;
  } else if (east - west > 180 && Array.isArray(center) && Number.isFinite(Number(center[0]))) {
    const cLon = Number(center[0]);
    if (cLon > 90 || cLon < -90) {
      const shiftedWest = west < 0 ? west + 360 : west;
      const shiftedEast = east < 0 ? east + 360 : east;
      if (Math.abs(shiftedEast - shiftedWest) <= 180) {
        west = Math.min(shiftedWest, shiftedEast);
        east = Math.max(shiftedWest, shiftedEast);
      }
    }
  }
  return [west, south, east, north];
}

function isValidCenter(center) {
  return (
    Array.isArray(center) &&
    center.length >= 2 &&
    Number.isFinite(Number(center[0])) &&
    Number.isFinite(Number(center[1]))
  );
}

function formatPropertyValue(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    const primitives = value
      .filter((item) => item !== null && item !== undefined && (typeof item === 'string' || typeof item === 'number'))
      .map((item) => String(item).trim())
      .filter(Boolean);
    return primitives.join(', ');
  }
  return '';
}

function collectDisplayFields(entry, layer, locale, fallbackLocale, maxFallback = 10) {
  const props = entry?.properties || {};
  const fields = [];
  const usedKeys = new Set();
  const tooltipSpec = Array.isArray(layer?.tooltip) ? layer.tooltip : [];

  for (const item of tooltipSpec) {
    const rawField = typeof item === 'string' ? item : item?.field;
    const field = typeof rawField === 'string' ? rawField : localize(rawField, locale, fallbackLocale);
    if (!field) continue;
    const rawLabel = typeof item === 'string' ? item : item?.label ?? rawField;
    const label = localize(rawLabel, locale, fallbackLocale) || field;
    const value = formatPropertyValue(pickLocalizedProperty(props, field, locale, fallbackLocale));
    usedKeys.add(field);
    usedKeys.add(`${field}_${locale}`);
    usedKeys.add(`${field}_${fallbackLocale}`);
    usedKeys.add(`${field}_en`);
    usedKeys.add(`${field}_zh`);
    if (!value) continue;
    fields.push({ key: field, label, value });
  }

  if (tooltipSpec.length > 0 && fields.length > 0) {
    return fields;
  }

  let extraCount = 0;
  for (const [key, rawValue] of Object.entries(props)) {
    if (fields.length >= tooltipSpec.length + maxFallback && tooltipSpec.length > 0) break;
    if (extraCount >= maxFallback) break;
    if (key.startsWith('__atlas_') || INTERNAL_PROP_KEYS.has(key) || usedKeys.has(key)) continue;
    const localeSuffixMatch = key.match(/^(.+)_(zh|en)$/);
    if (localeSuffixMatch) {
      const base = localeSuffixMatch[1];
      const suffix = localeSuffixMatch[2];
      if (usedKeys.has(base)) continue;
      if (suffix !== locale && Object.hasOwn(props, base)) continue;
    }
    const value = formatPropertyValue(rawValue);
    if (!value) continue;
    usedKeys.add(key);
    fields.push({ key, label: key, value });
    extraCount += 1;
  }

  return fields;
}

function buildCardMatchData(doc) {
  const config = doc.infoCard || doc.cityCard;
  const normSet = new Set();
  const byNorm = new Map();
  const allowedLayers =
    config && Array.isArray(config.layers) && config.layers.length
      ? new Set(config.layers)
      : null;
  if (!config || !Array.isArray(config.entries) || !config.entries.length) {
    return { normSet, byNorm, matchField: null, allowedLayers };
  }
  const matchField = config.matchField || 'name';
  for (const entry of config.entries) {
    const candidates = [
      entry[matchField],
      entry[`${matchField}_en`],
      matchField === 'name' ? entry.label : null,
    ];
    const canonical = entry[matchField] ?? entry[`${matchField}_en`] ?? '';
    for (const raw of candidates) {
      if (raw === undefined || raw === null) continue;
      const trimmed = String(raw).trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      const norm = normalizeSearchText(trimmed);
      normSet.add(lower);
      if (norm) normSet.add(norm);
      const value = String(canonical).trim() || trimmed;
      if (!byNorm.has(lower)) byNorm.set(lower, value);
      if (norm && !byNorm.has(norm)) byNorm.set(norm, value);
    }
  }
  return { normSet, byNorm, matchField, allowedLayers };
}

function findFeatureGeometry(entry, layer) {
  if (entry?.geometry && typeof entry.geometry === 'object' && entry.geometry.type) {
    return entry.geometry;
  }
  const data = layer?.data;
  if (data && Array.isArray(data.features)) {
    const features = data.features;
    if (
      typeof entry?.featureIndex === 'number' &&
      Number.isInteger(entry.featureIndex) &&
      features[entry.featureIndex]?.geometry
    ) {
      return features[entry.featureIndex].geometry;
    }
    const targetProps = entry?.properties;
    if (targetProps) {
      const refMatch = features.find((f) => f && f.properties === targetProps && f.geometry);
      if (refMatch) return refMatch.geometry;
    }
    const targetId = targetProps?.id ?? entry?.focusKey;
    if (targetId !== undefined && targetId !== null) {
      const idMatch = features.find(
        (f) =>
          f &&
          f.geometry &&
          (String(f.id ?? '') === String(targetId) ||
            String(f.properties?.id ?? '') === String(targetId))
      );
      if (idMatch) return idMatch.geometry;
    }
    if (entry?.title) {
      const titleNorm = String(entry.title).trim().toLowerCase();
      const nameMatch = features.find((f) => {
        const p = f?.properties;
        if (!p || !f.geometry) return false;
        return [p.name, p.name_en, p.title, p.title_en, p.label]
          .some((v) => v != null && String(v).trim().toLowerCase() === titleNorm);
      });
      if (nameMatch) return nameMatch.geometry;
    }
  }
  const geomType = String(entry?.geometryType || '').toLowerCase();
  if (geomType.includes('polygon')) {
    const b = normalizeBounds(entry?.bounds, entry?.center);
    if (b) {
      const [w, s, e, n] = b;
      return {
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ],
      };
    }
  }
  if (isValidCenter(entry?.center)) {
    return {
      type: 'Point',
      coordinates: [Number(entry.center[0]), Number(entry.center[1])],
    };
  }
  return null;
}

function updateUrlFocus(focusParam, clearQuery = false) {
  try {
    const url = new URL(window.location.href);
    if (focusParam) {
      url.searchParams.set('focus', focusParam);
      if (clearQuery) url.searchParams.delete('q');
    } else {
      url.searchParams.delete('focus');
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore sandboxed history errors */
  }
}

function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => fallbackCopy(text)
    );
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------- main factory */

export function setupSearchBox({
  map,
  doc,
  state,
  deferredLoader,
  getTokens,
  setLayerVisibility,
  closeSettings,
  getCityCard,
  ensureCityCard,
}) {
  if (doc?.spec?.search?.enabled === false) return null;
  const app = byId('atlas-app');
  if (!app || !map || !doc) return null;

  const localeOf = () => state.locale || state.defaultLocale || 'zh';
  const fallbackLocale = state.defaultLocale || 'zh';
  const specSearch = doc.spec?.search || null;
  const cardMatch = buildCardMatchData(doc);
  const layerById = () => new Map(doc.layers.map((layer) => [layer.id, layer]));

  /* --------------------------------------------------- DOM construction */

  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'atlas-ctrl-btn';
  triggerBtn.dataset.control = 'search';
  triggerBtn.setAttribute('aria-expanded', 'false');
  triggerBtn.setAttribute('aria-controls', 'atlas-search-panel');
  triggerBtn.appendChild(createIcon('search'));

  const controlStack =
    document.querySelector('.atlas-map-controls .atlas-control-stack') ||
    document.querySelector('.atlas-map-controls');
  if (controlStack) {
    controlStack.prepend(triggerBtn);
  } else {
    app.appendChild(triggerBtn);
  }

  // Command panel
  const panel = mk('div', 'atlas-search-panel');
  panel.id = 'atlas-search-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.hidden = true;

  const head = mk('div', 'atlas-search-head');
  const headIcon = createIcon('search', 'atlas-icon atlas-search-lead-icon');
  const input = mk('input', 'atlas-search-input');
  input.id = 'atlas-search-input';
  input.type = 'search';
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'atlas-search-list');
  input.setAttribute('aria-expanded', 'false');

  const clearBtn = mk('button', 'atlas-search-clear');
  clearBtn.type = 'button';
  clearBtn.dataset.control = 'search-clear';
  clearBtn.hidden = true;
  clearBtn.textContent = uiText(localeOf(), 'searchClear');

  const closeBtn = mk('button', 'atlas-search-close');
  closeBtn.type = 'button';
  closeBtn.dataset.control = 'search-close';
  closeBtn.appendChild(createIcon('close'));

  head.append(headIcon, input, clearBtn, closeBtn);

  const chipsEl = mk('div', 'atlas-search-chips');
  chipsEl.id = 'atlas-search-chips';
  chipsEl.setAttribute('role', 'tablist');

  const listEl = mk('ul', 'atlas-search-list');
  listEl.id = 'atlas-search-list';
  listEl.setAttribute('role', 'listbox');

  const emptyEl = mk('div', 'atlas-search-empty');
  emptyEl.setAttribute('aria-live', 'polite');

  const deferredBar = mk('div', 'atlas-search-deferred');
  deferredBar.hidden = true;
  const deferredBtn = mk('button', 'atlas-search-deferred-btn');
  deferredBtn.type = 'button';
  deferredBar.appendChild(deferredBtn);

  const liveEl = mk('div', 'sr-only');
  liveEl.setAttribute('aria-live', 'polite');

  panel.append(head, chipsEl, listEl, emptyEl, deferredBar, liveEl);
  app.appendChild(panel);

  // Pinned Tooltip
  const pinnedEl = mk('div', 'atlas-search-pinned');
  pinnedEl.id = 'atlas-search-pinned';
  pinnedEl.setAttribute('role', 'status');
  pinnedEl.hidden = true;

  const pinnedHead = mk('div', 'atlas-search-pinned-head');
  const pinnedSwatch = mk('span', 'atlas-search-swatch');
  pinnedSwatch.setAttribute('aria-hidden', 'true');
  const pinnedTitleWrap = mk('div', 'atlas-search-pinned-heading');
  const pinnedLayer = mk('span', 'atlas-search-pinned-layer');
  const pinnedTitle = mk('strong', 'atlas-search-pinned-title');
  pinnedTitleWrap.append(pinnedLayer, pinnedTitle);

  const pinnedCopyBtn = mk('button', 'atlas-search-pinned-copy');
  pinnedCopyBtn.type = 'button';
  pinnedCopyBtn.dataset.searchCopy = '';
  pinnedCopyBtn.appendChild(createIcon('link'));

  const pinnedCloseBtn = mk('button', 'atlas-search-pinned-close');
  pinnedCloseBtn.type = 'button';
  pinnedCloseBtn.dataset.searchPinnedClose = '';
  pinnedCloseBtn.appendChild(createIcon('close'));

  pinnedHead.append(pinnedSwatch, pinnedTitleWrap, pinnedCopyBtn, pinnedCloseBtn);
  const pinnedBody = mk('div', 'atlas-search-pinned-body');
  pinnedEl.append(pinnedHead, pinnedBody);
  app.appendChild(pinnedEl);

  // Detailed generic feature card
  const featureCardEl = mk('aside', 'atlas-feature-card');
  featureCardEl.id = 'atlas-feature-card';
  featureCardEl.setAttribute('role', 'dialog');
  featureCardEl.setAttribute('aria-modal', 'false');
  featureCardEl.setAttribute('aria-labelledby', 'atlas-feature-card-title');
  featureCardEl.hidden = true;

  const fcHead = mk('header', 'atlas-feature-card-head');
  const fcSwatch = mk('span', 'atlas-feature-card-swatch');
  fcSwatch.setAttribute('aria-hidden', 'true');
  const fcHeading = mk('div', 'atlas-feature-card-heading');
  const fcEyebrow = mk('p', 'atlas-feature-card-eyebrow');
  const fcTitle = mk('h2', 'atlas-feature-card-title');
  fcTitle.id = 'atlas-feature-card-title';
  const fcSub = mk('p', 'atlas-feature-card-sub');
  fcHeading.append(fcEyebrow, fcTitle, fcSub);
  const fcCloseBtn = mk('button', 'atlas-feature-card-close');
  fcCloseBtn.type = 'button';
  fcCloseBtn.dataset.featureCardClose = '';
  fcCloseBtn.appendChild(createIcon('close'));
  fcHead.append(fcSwatch, fcHeading, fcCloseBtn);

  const fcBody = mk('div', 'atlas-feature-card-body');
  const fcGrid = mk('dl', 'atlas-feature-grid');
  fcBody.appendChild(fcGrid);

  const fcFoot = mk('footer', 'atlas-feature-card-foot');
  const fcCopyBtn = mk('button', 'atlas-feature-copy');
  fcCopyBtn.type = 'button';
  fcCopyBtn.dataset.searchCopy = '';
  fcCopyBtn.appendChild(createIcon('link'));
  const fcCopyLabel = mk('span', 'atlas-feature-copy-label');
  fcCopyBtn.appendChild(fcCopyLabel);
  fcFoot.appendChild(fcCopyBtn);

  featureCardEl.append(fcHead, fcBody, fcFoot);
  app.appendChild(featureCardEl);

  /* -------------------------------------------------------------- state */

  let index = null;
  let activeLayerId = 'all';
  let currentQuery = '';
  let lastResult = { items: [], total: 0, perLayerCounts: {}, matchedTokens: [] };
  let activeIndex = -1;
  let focused = null; // { entry, layer, mode, focusParam }
  let highlightHasPoint = false;
  let pulseRaf = 0;
  let pulseStart = 0;
  let posRaf = 0;
  let debounceTimer = 0;
  let loadingDeferred = false;
  const copyTimers = new WeakMap();

  /* ------------------------------------------------------- index helpers */

  function ensureIndex(forceRebuild = false) {
    if (!index || forceRebuild) {
      index = buildSearchIndex(doc, {
        locale: localeOf(),
        fallbackLocale,
        cardMatchSet: cardMatch.normSet,
      });
    }
    return index;
  }

  function resolveCardMatchName(entry) {
    if (!entry || !cardMatch.normSet.size) return null;
    if (cardMatch.allowedLayers && !cardMatch.allowedLayers.has(entry.layerId)) return null;
    const props = entry.properties || {};
    const field = cardMatch.matchField;
    const candidates = [
      entry.title,
      entry.titleNorm,
      field ? props[field] : null,
      field ? props[`${field}_en`] : null,
      props.name,
      props.name_en,
      props.label,
    ];
    for (const raw of candidates) {
      if (raw === undefined || raw === null) continue;
      const lower = String(raw).trim().toLowerCase();
      if (lower && cardMatch.byNorm.has(lower)) return cardMatch.byNorm.get(lower);
      const norm = normalizeSearchText(raw);
      if (norm && cardMatch.byNorm.has(norm)) return cardMatch.byNorm.get(norm);
    }
    return null;
  }

  function getLayerObject(layerId) {
    return doc.layers.find((item) => item.id === layerId) || null;
  }

  function getLayerLabel(item) {
    if (item?.layerTitle) return localize(item.layerTitle, localeOf(), fallbackLocale);
    if (item?.title && !item?.layerId) return localize(item.title, localeOf(), fallbackLocale);
    const id = typeof item === 'string' ? item : item?.layerId ?? item?.id;
    const layer = getLayerObject(id);
    return layer ? localize(layer.title || layer.id, localeOf(), fallbackLocale) : String(id || '');
  }

  /* -------------------------------------------------- highlight overlay */

  function highlightColors() {
    const tokens = (typeof getTokens === 'function' ? getTokens() : null) || doc.theme?.tokens || {};
    return {
      accent: tokens.accent || '#0f6f7a',
      surface: tokens.surface || '#ffffff',
    };
  }

  function ensureHighlightLayers() {
    const { accent, surface } = highlightColors();
    if (!map.getSource(HIGHLIGHT_SOURCE_ID)) {
      map.addSource(HIGHLIGHT_SOURCE_ID, { type: 'geojson', data: EMPTY_FC });
    }
    if (!map.getLayer(HIGHLIGHT_FILL_ID)) {
      map.addLayer({
        id: HIGHLIGHT_FILL_ID,
        type: 'fill',
        source: HIGHLIGHT_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': accent,
          'fill-opacity': 0.16,
        },
      });
    }
    if (!map.getLayer(HIGHLIGHT_LINE_ID)) {
      map.addLayer({
        id: HIGHLIGHT_LINE_ID,
        type: 'line',
        source: HIGHLIGHT_SOURCE_ID,
        filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': accent,
          'line-width': 3.5,
          'line-opacity': 0.92,
        },
      });
    }
    if (!map.getLayer(HIGHLIGHT_HALO_ID)) {
      map.addLayer({
        id: HIGHLIGHT_HALO_ID,
        type: 'circle',
        source: HIGHLIGHT_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 20,
          'circle-color': accent,
          'circle-opacity': 0.18,
          'circle-stroke-color': accent,
          'circle-stroke-width': 1.8,
          'circle-stroke-opacity': 0.72,
        },
      });
    }
    if (!map.getLayer(HIGHLIGHT_POINT_ID)) {
      map.addLayer({
        id: HIGHLIGHT_POINT_ID,
        type: 'circle',
        source: HIGHLIGHT_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 7,
          'circle-color': accent,
          'circle-stroke-color': surface,
          'circle-stroke-width': 2.5,
        },
      });
    }
  }

  function raiseHighlightLayers() {
    for (const id of HIGHLIGHT_LAYER_IDS) {
      if (map.getLayer(id)) {
        try {
          map.moveLayer(id);
        } catch {
          /* ignore */
        }
      }
    }
  }

  function stopPulse() {
    if (pulseRaf) {
      cancelAnimationFrame(pulseRaf);
      pulseRaf = 0;
    }
  }

  function applyStaticHalo() {
    if (!map.getLayer(HIGHLIGHT_HALO_ID)) return;
    map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-radius', 20);
    map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-opacity', 0.16);
    map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-stroke-width', 1.8);
    map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-stroke-opacity', 0.72);
  }

  function startPulse() {
    stopPulse();
    if (!highlightHasPoint || !map.getLayer(HIGHLIGHT_HALO_ID)) return;
    if (reducedMotion() || document.hidden) {
      applyStaticHalo();
      return;
    }
    pulseStart = performance.now();
    const tick = (now) => {
      if (!highlightHasPoint || document.hidden || reducedMotion() || !map.getLayer(HIGHLIGHT_HALO_ID)) {
        pulseRaf = 0;
        return;
      }
      const phase = ((now - pulseStart) % PULSE_PERIOD_MS) / PULSE_PERIOD_MS;
      const eased = 1 - Math.pow(1 - phase, 2);
      const radius = 14 + eased * 16;
      const opacity = 0.32 * (1 - eased) + 0.04;
      const strokeOpacity = 0.76 * (1 - eased) + 0.12;
      map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-radius', radius);
      map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-opacity', opacity);
      map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-stroke-opacity', strokeOpacity);
      pulseRaf = requestAnimationFrame(tick);
    };
    pulseRaf = requestAnimationFrame(tick);
  }

  function renderHighlight(entry, layer) {
    const geometry = findFeatureGeometry(entry, layer);
    if (!geometry) {
      highlightHasPoint = false;
      stopPulse();
      const source = map.getSource(HIGHLIGHT_SOURCE_ID);
      if (source && typeof source.setData === 'function') source.setData(EMPTY_FC);
      return;
    }
    ensureHighlightLayers();
    raiseHighlightLayers();
    const features = [{ type: 'Feature', properties: {}, geometry }];
    const gType = String(geometry.type || '');
    highlightHasPoint = gType === 'Point' || gType === 'MultiPoint';
    const source = map.getSource(HIGHLIGHT_SOURCE_ID);
    if (source && typeof source.setData === 'function') {
      source.setData({ type: 'FeatureCollection', features });
    }
    refreshHighlightStyle();
    if (highlightHasPoint) startPulse();
    else stopPulse();
  }

  function clearHighlightOverlay() {
    highlightHasPoint = false;
    stopPulse();
    const source = map.getSource(HIGHLIGHT_SOURCE_ID);
    if (source && typeof source.setData === 'function') source.setData(EMPTY_FC);
  }

  function refreshHighlightStyle() {
    const { accent, surface } = highlightColors();
    if (map.getLayer(HIGHLIGHT_FILL_ID)) {
      map.setPaintProperty(HIGHLIGHT_FILL_ID, 'fill-color', accent);
    }
    if (map.getLayer(HIGHLIGHT_LINE_ID)) {
      map.setPaintProperty(HIGHLIGHT_LINE_ID, 'line-color', accent);
    }
    if (map.getLayer(HIGHLIGHT_HALO_ID)) {
      map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-color', accent);
      map.setPaintProperty(HIGHLIGHT_HALO_ID, 'circle-stroke-color', accent);
    }
    if (map.getLayer(HIGHLIGHT_POINT_ID)) {
      map.setPaintProperty(HIGHLIGHT_POINT_ID, 'circle-color', accent);
      map.setPaintProperty(HIGHLIGHT_POINT_ID, 'circle-stroke-color', surface);
    }
  }

  /* --------------------------------------------------- copy link helper */

  function buildFocusShareUrl(focusParam) {
    const base =
      typeof window.__atlas?.getShareUrl === 'function'
        ? window.__atlas.getShareUrl()
        : window.location.href;
    const url = new URL(base, window.location.href);
    if (focusParam) url.searchParams.set('focus', focusParam);
    url.searchParams.delete('q');
    return url.href;
  }

  function handleCopyLink(button) {
    if (!focused?.focusParam) return;
    const locale = localeOf();
    const href = buildFocusShareUrl(focused.focusParam);
    copyTextSafe(href).then((ok) => {
      if (!ok) return;
      const prev = copyTimers.get(button);
      if (prev) clearTimeout(prev);
      button.classList.add('is-copied');
      const label = button.querySelector('.atlas-feature-copy-label');
      if (label) label.textContent = uiText(locale, 'searchCopied');
      else button.setAttribute('aria-label', uiText(locale, 'searchCopied'));
      button.setAttribute('title', uiText(locale, 'searchCopied'));
      const icon = button.querySelector('svg');
      if (icon) icon.replaceWith(createIcon('check'));
      const timer = setTimeout(() => {
        button.classList.remove('is-copied');
        const curLocale = localeOf();
        const curLabel = button.querySelector('.atlas-feature-copy-label');
        const text = uiText(curLocale, 'searchCopyLink');
        if (curLabel) curLabel.textContent = text;
        button.setAttribute('aria-label', text);
        button.setAttribute('title', text);
        const curIcon = button.querySelector('svg');
        if (curIcon) curIcon.replaceWith(createIcon('link'));
      }, 1800);
      copyTimers.set(button, timer);
    });
  }

  /* ------------------------------------------ pinned tooltip & card UI */

  function positionPinnedTooltip() {
    if (!focused || focused.mode !== 'tooltip') {
      pinnedEl.hidden = true;
      return;
    }
    const center = focused.entry.center;
    if (!isValidCenter(center)) {
      pinnedEl.hidden = true;
      return;
    }
    const lon = Number(center[0]);
    const lat = Number(center[1]);
    if (!isVisibleOnGlobe(map, lon, lat)) {
      pinnedEl.hidden = true;
      return;
    }
    let pt;
    try {
      pt = map.project([lon, lat]);
    } catch {
      pinnedEl.hidden = true;
      return;
    }
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      pinnedEl.hidden = true;
      return;
    }
    pinnedEl.hidden = false;
    const vw = window.innerWidth || app.clientWidth || 1280;
    const vh = window.innerHeight || app.clientHeight || 720;
    const rect = pinnedEl.getBoundingClientRect();
    const w = rect.width || 240;
    const h = rect.height || 84;
    const pad = 12;
    const gap = 16;
    let x = pt.x - w / 2;
    let y = pt.y - h - gap;
    if (y < pad) y = pt.y + gap;
    x = Math.max(pad, Math.min(vw - w - pad, x));
    y = Math.max(pad, Math.min(vh - h - pad, y));
    pinnedEl.style.left = `${Math.round(x)}px`;
    pinnedEl.style.top = `${Math.round(y)}px`;
  }

  function schedulePinnedPosition() {
    if (!focused || focused.mode !== 'tooltip') return;
    if (posRaf) return;
    posRaf = requestAnimationFrame(() => {
      posRaf = 0;
      positionPinnedTooltip();
    });
  }

  function renderPinnedTooltip(entry, layer) {
    const locale = localeOf();
    const { accent } = highlightColors();
    pinnedSwatch.style.backgroundColor = entry.color || accent;
    pinnedLayer.textContent = getLayerLabel(entry) || getLayerLabel(layer);
    pinnedTitle.textContent = entry.title || entry.focusKey;

    pinnedBody.replaceChildren();
    const fields = collectDisplayFields(entry, layer, locale, fallbackLocale, 6);
    if (fields.length) {
      for (const { label, value } of fields) {
        const line = mk('div', 'atlas-search-pinned-line');
        line.append(
          mk('span', 'atlas-search-pinned-key', `${label}${uiText(locale, 'colon')}`),
          mk('span', 'atlas-search-pinned-val', value)
        );
        pinnedBody.appendChild(line);
      }
    } else if (entry.subtitle) {
      pinnedBody.appendChild(mk('div', 'atlas-search-pinned-line', entry.subtitle));
    }
    const coords = formatLngLat(entry.center);
    if (coords) {
      pinnedBody.appendChild(mk('div', 'atlas-search-pinned-coords', coords));
    }

    pinnedCopyBtn.setAttribute('aria-label', uiText(locale, 'searchCopyLink'));
    pinnedCopyBtn.setAttribute('title', uiText(locale, 'searchCopyLink'));
    pinnedCloseBtn.setAttribute('aria-label', uiText(locale, 'searchPinnedClose'));
    pinnedCloseBtn.setAttribute('title', uiText(locale, 'searchPinnedClose'));
    positionPinnedTooltip();
  }

  function renderFeatureCard(entry, layer) {
    const locale = localeOf();
    const { accent } = highlightColors();
    fcSwatch.style.backgroundColor = entry.color || accent;
    fcEyebrow.textContent = getLayerLabel(entry) || getLayerLabel(layer);
    fcTitle.textContent = entry.title || entry.focusKey;
    fcSub.textContent = entry.subtitle || '';
    fcSub.hidden = !entry.subtitle;

    fcGrid.replaceChildren();
    const fields = collectDisplayFields(entry, layer, locale, fallbackLocale, 12);
    for (const { label, value } of fields) {
      const kv = mk('div', 'atlas-feature-kv');
      kv.append(mk('dt', '', label), mk('dd', '', value));
      fcGrid.appendChild(kv);
    }
    const coords = formatLngLat(entry.center);
    if (coords) {
      const kv = mk('div', 'atlas-feature-kv is-coords');
      const dd = mk('dd', 'atlas-feature-coords', coords);
      kv.append(mk('dt', '', uiText(locale, 'searchCoords')), dd);
      fcGrid.appendChild(kv);
    }

    fcCloseBtn.setAttribute('aria-label', uiText(locale, 'close'));
    fcCloseBtn.setAttribute('title', uiText(locale, 'close'));
    fcCopyLabel.textContent = uiText(locale, 'searchCopyLink');
    fcCopyBtn.setAttribute('aria-label', uiText(locale, 'searchCopyLink'));
    fcCopyBtn.setAttribute('title', uiText(locale, 'searchCopyLink'));
    featureCardEl.hidden = false;
  }

  function hideFeatureOverlays() {
    pinnedEl.hidden = true;
    featureCardEl.hidden = true;
  }

  /* --------------------------------------------------- search panel UI */

  function renderDeferredBar() {
    const idx = index;
    const deferred = idx && Array.isArray(idx.deferredLayers) ? idx.deferredLayers : [];
    if (!deferred.length) {
      deferredBar.hidden = true;
      return;
    }
    deferredBar.hidden = false;
    deferredBtn.disabled = loadingDeferred;
    deferredBtn.textContent = loadingDeferred
      ? uiText(localeOf(), 'searchLoading')
      : uiText(localeOf(), 'searchLoadDeferred', deferred.length);
  }

  function renderChips() {
    const locale = localeOf();
    const idx = index;
    chipsEl.replaceChildren();
    if (!idx) return;

    const layersList = Array.isArray(idx.layers) ? idx.layers : [];
    if (layersList.length <= 1) {
      chipsEl.hidden = true;
      return;
    }
    chipsEl.hidden = false;

    const addChip = (id, label, count) => {
      const chip = mk('button', 'atlas-search-chip');
      chip.type = 'button';
      chip.dataset.searchLayer = id;
      chip.setAttribute('role', 'tab');
      const active = activeLayerId === id;
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      chip.setAttribute('aria-selected', active ? 'true' : 'false');
      chip.textContent = count !== null && count !== undefined ? `${label} (${count})` : label;
      chip.addEventListener('click', () => {
        activeLayerId = id;
        runQuery(currentQuery);
        input.focus({ preventScroll: true });
      });
      chipsEl.appendChild(chip);
    };

    const hasQuery = currentQuery.trim().length > 0;
    const countsSum = Object.values(lastResult.perLayerCounts || {}).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0
    );
    const allCount = hasQuery ? (activeLayerId === 'all' ? lastResult.total : countsSum) : idx.entries.length;
    addChip('all', uiText(locale, 'searchAll'), allCount);

    for (const item of layersList) {
      const id = typeof item === 'string' ? item : item.layerId ?? item.id;
      if (!id) continue;
      const count = hasQuery ? readLayerCount(lastResult.perLayerCounts, id) : (item.count ?? null);
      addChip(id, getLayerLabel(item), count);
    }
  }

  function setActiveIndex(nextIndex) {
    const options = listEl.querySelectorAll('.atlas-search-item');
    if (!options.length) {
      activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    const clamped = ((nextIndex % options.length) + options.length) % options.length;
    activeIndex = clamped;
    options.forEach((opt, i) => {
      const selected = i === clamped;
      opt.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) {
        input.setAttribute('aria-activedescendant', opt.id);
        if (typeof opt.scrollIntoView === 'function') {
          opt.scrollIntoView({ block: 'nearest' });
        }
      }
    });
  }

  function renderResults(result) {
    const locale = localeOf();
    const { accent } = highlightColors();
    const items = Array.isArray(result?.items) ? result.items : [];
    const tokens = result?.matchedTokens || [];
    const layersMap = layerById();

    listEl.replaceChildren();
    clearBtn.hidden = !currentQuery;

    if (!items.length) {
      listEl.hidden = true;
      emptyEl.hidden = false;
      emptyEl.textContent = currentQuery.trim()
        ? uiText(locale, 'searchNoResults')
        : uiText(locale, 'searchHint');
      activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
      liveEl.textContent = currentQuery.trim() ? uiText(locale, 'searchNoResults') : '';
      return;
    }

    listEl.hidden = false;
    emptyEl.hidden = true;

    items.forEach((item, i) => {
      const entry = item.entry || item;
      const layer = layersMap.get(entry.layerId);
      const li = mk('li', 'atlas-search-item');
      li.id = `atlas-search-opt-${i}`;
      li.setAttribute('role', 'option');
      li.dataset.focusKey = String(entry.focusKey ?? '');
      li.dataset.layerId = String(entry.layerId ?? '');
      li.setAttribute('aria-selected', i === 0 ? 'true' : 'false');

      const swatch = mk('span', 'atlas-search-swatch');
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.backgroundColor = entry.color || accent;

      const body = mk('span', 'atlas-search-body');
      const titleEl = mk('span', 'atlas-search-title');
      appendHighlightedText(titleEl, entry.title || entry.focusKey, tokens);
      body.appendChild(titleEl);

      const subParts = [];
      const layerLabel = getLayerLabel(entry);
      if (layerLabel) subParts.push(layerLabel);
      if (entry.subtitle) subParts.push(entry.subtitle);
      const subEl = mk('span', 'atlas-search-sub');
      const matchTextNorm = normalizeSearchText(item.matchText);
      const alreadyShown =
        !matchTextNorm ||
        matchTextNorm === normalizeSearchText(entry.title) ||
        subParts.some((part) => normalizeSearchText(part).includes(matchTextNorm));
      if (!alreadyShown && item.matchField && item.matchField !== 'title' && item.matchField !== 'titleNorm') {
        const prefix = subParts.length ? `${subParts.join(' · ')} · ` : '';
        if (prefix) subEl.appendChild(document.createTextNode(prefix));
        appendHighlightedText(subEl, item.matchText, tokens);
      } else {
        appendHighlightedText(subEl, subParts.join(' · '), tokens);
      }
      body.appendChild(subEl);

      const meta = mk('span', 'atlas-search-meta');
      if (state.visibility[entry.layerId] === false) {
        meta.appendChild(mk('span', 'atlas-search-badge is-hidden', uiText(locale, 'searchHidden')));
      }
      const mode = resolveResultView(
        entry,
        layer,
        specSearch,
        Boolean(resolveCardMatchName(entry))
      );
      meta.appendChild(
        mk(
          'span',
          'atlas-search-badge is-mode',
          uiText(locale, mode === 'card' ? 'searchModeCard' : 'searchModeTooltip')
        )
      );
      if (Number(item.duplicateCount) > 1) {
        meta.appendChild(mk('span', 'atlas-search-badge is-dup', `×${item.duplicateCount}`));
      }

      li.append(swatch, body, meta);
      li.addEventListener('pointerenter', () => setActiveIndex(i));
      li.addEventListener('click', (event) => {
        event.preventDefault();
        focusFeature(entry.layerId, entry.focusKey);
      });
      listEl.appendChild(li);
    });

    activeIndex = 0;
    input.setAttribute('aria-activedescendant', 'atlas-search-opt-0');
    liveEl.textContent = uiText(locale, 'searchCount', result.total ?? items.length);
  }

  function runQuery(query, opts = {}) {
    currentQuery = String(query ?? '');
    const idx = ensureIndex();
    const layerId = opts.layerId !== undefined ? opts.layerId : activeLayerId;
    const result = querySearchIndex(idx, currentQuery, {
      layerId: layerId && layerId !== 'all' ? layerId : undefined,
      limit: opts.limit ?? DEFAULT_LIMIT,
      locale: localeOf(),
      fallbackLocale,
    });
    lastResult = result;
    renderChips();
    renderResults(result);
    renderDeferredBar();
    return result;
  }

  /* --------------------------------------------------- camera movement */

  function moveCameraTo(entry, opts = {}) {
    const animate = opts.animate !== false && !reducedMotion();
    const duration = animate ? 750 : 0;
    const maxSpecZoom = Number.isFinite(doc.spec?.view?.maxZoom) ? doc.spec.view.maxZoom : 22;
    const gType = String(entry?.geometryType || '').toLowerCase();
    const bounds = normalizeBounds(entry?.bounds, entry?.center);
    const hasExtent = bounds && (Math.abs(bounds[2] - bounds[0]) > 1e-5 || Math.abs(bounds[3] - bounds[1]) > 1e-5);

    if (hasExtent && !gType.includes('point')) {
      const [w, s, e, n] = bounds;
      const mobile = window.innerWidth <= 700;
      const mapEl = map.getContainer();
      const mapW = mapEl?.clientWidth || window.innerWidth || 1280;
      const mapH = mapEl?.clientHeight || window.innerHeight || 720;
      const padding = mobile
        ? {
            top: Math.min(88, Math.floor(mapH * 0.16)),
            bottom: Math.min(160, Math.floor(mapH * 0.28)),
            left: Math.min(24, Math.floor(mapW * 0.08)),
            right: Math.min(24, Math.floor(mapW * 0.08)),
          }
        : {
            top: Math.min(96, Math.floor(mapH * 0.15)),
            bottom: Math.min(80, Math.floor(mapH * 0.14)),
            left: Math.min(100, Math.floor(mapW * 0.12)),
            right: Math.min(120, Math.floor(mapW * 0.16)),
          };
      const maxZoom = Math.min(maxSpecZoom, entry.zoom || 7.5);
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding, maxZoom, duration }
      );
      return;
    }

    if (isValidCenter(entry?.center)) {
      const center = [Number(entry.center[0]), Number(entry.center[1])];
      const targetZoom = Math.min(maxSpecZoom, Math.max(map.getZoom(), entry.zoom || 6));
      if (duration === 0) {
        map.jumpTo({ center, zoom: targetZoom });
      } else {
        map.flyTo({ center, zoom: targetZoom, duration, essential: true });
      }
    }
  }

  /* ------------------------------------------------- deferred loading */

  async function loadAllDeferredLayers() {
    if (loadingDeferred) return 0;
    const idx = ensureIndex();
    const deferred = Array.isArray(idx.deferredLayers) ? [...idx.deferredLayers] : [];
    if (!deferred.length) return 0;
    loadingDeferred = true;
    renderDeferredBar();
    let loadedCount = 0;
    try {
      for (const item of deferred) {
        const id = typeof item === 'string' ? item : item?.layerId ?? item?.id;
        const layer = getLayerObject(id);
        if (!layer) continue;
        try {
          if (deferredLoader?.needsLoad?.(layer)) {
            await deferredLoader.ensure(layer);
          } else if (typeof deferredLoader?.ensureLoaded === 'function') {
            await deferredLoader.ensureLoaded(layer);
          }
          idx.addLayer(layer);
          loadedCount += 1;
        } catch (error) {
          console.warn('[atlas] deferred search layer load failed', id, error);
        }
      }
    } finally {
      loadingDeferred = false;
      runQuery(currentQuery);
    }
    return loadedCount;
  }

  /* ---------------------------------------------------- public actions */

  function openSearch() {
    ensureIndex();
    if (closeSettings) closeSettings();
    panel.hidden = false;
    triggerBtn.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-expanded', 'true');
    runQuery(input.value || currentQuery);
    requestAnimationFrame(() => input.focus({ preventScroll: true }));
    return true;
  }

  function closeSearch(opts = {}) {
    if (panel.hidden) return false;
    panel.hidden = true;
    triggerBtn.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-expanded', 'false');
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = 0;
    }
    if (opts.focus !== false) triggerBtn.focus({ preventScroll: true });
    return true;
  }

  async function focusFeature(layerId, key, opts = {}) {
    const idx = ensureIndex();
    const layer = getLayerObject(layerId);
    if (!layer) return false;

    if (deferredLoader?.needsLoad?.(layer)) {
      await deferredLoader.ensure(layer);
      idx.addLayer(layer);
    } else if (typeof deferredLoader?.ensureLoaded === 'function' && !layer.data) {
      await deferredLoader.ensureLoaded(layer);
      idx.addLayer(layer);
    }

    const entry = findEntryByFocus(idx, layerId, key);
    if (!entry) return false;

    if (state.visibility[layerId] === false && typeof setLayerVisibility === 'function') {
      setLayerVisibility(layerId, true);
    }

    closeSearch({ focus: false });
    if (closeSettings) closeSettings();

    const cardMatchName = resolveCardMatchName(entry);
    const mode = resolveResultView(entry, layer, specSearch, Boolean(cardMatchName));
    const focusParam = formatFocusParam(entry.layerId, entry.focusKey);
    focused = { entry, layer, mode, focusParam };

    renderHighlight(entry, layer);
    moveCameraTo(entry, opts);

    if (mode === 'card' && cardMatchName) {
      hideFeatureOverlays();
      let cityCard = typeof getCityCard === 'function' ? getCityCard() : null;
      if (!cityCard && typeof ensureCityCard === 'function') {
        cityCard = await ensureCityCard();
      }
      const opened = cityCard ? cityCard.openByName(cardMatchName) : false;
      if (!opened) {
        renderFeatureCard(entry, layer);
      }
    } else if (mode === 'card') {
      const cityCard = typeof getCityCard === 'function' ? getCityCard() : null;
      if (cityCard) cityCard.close({ focus: false });
      pinnedEl.hidden = true;
      renderFeatureCard(entry, layer);
    } else {
      const cityCard = typeof getCityCard === 'function' ? getCityCard() : null;
      if (cityCard) cityCard.close({ focus: false });
      featureCardEl.hidden = true;
      renderPinnedTooltip(entry, layer);
      if (typeof map.once === 'function') map.once('moveend', schedulePinnedPosition);
    }

    if (opts.updateUrl !== false) {
      updateUrlFocus(focusParam, true);
    }
    return true;
  }

  function clearSearchHighlight(opts = {}) {
    const hadAny = Boolean(focused || highlightHasPoint || !pinnedEl.hidden || !featureCardEl.hidden);
    focused = null;
    clearHighlightOverlay();
    hideFeatureOverlays();
    if (opts.updateUrl !== false) updateUrlFocus(null);
    return hadAny;
  }

  function getFocusedFeature() {
    if (!focused) return null;
    return {
      layerId: focused.entry.layerId,
      focusKey: focused.entry.focusKey,
      title: focused.entry.title,
      mode: focused.mode,
      focusParam: focused.focusParam,
      center: focused.entry.center ? [...focused.entry.center] : null,
      bounds: focused.entry.bounds ? [...focused.entry.bounds] : null,
      geometryType: focused.entry.geometryType,
    };
  }

  function updateText() {
    const locale = localeOf();
    const openLabel = uiText(locale, 'searchOpen');
    triggerBtn.setAttribute('aria-label', openLabel);
    triggerBtn.setAttribute('title', `${openLabel} (Ctrl+K)`);
    panel.setAttribute('aria-label', openLabel);
    input.placeholder = uiText(locale, 'searchPlaceholder');
    input.setAttribute('aria-label', openLabel);
    clearBtn.textContent = uiText(locale, 'searchClear');
    clearBtn.setAttribute('aria-label', uiText(locale, 'searchClear'));
    clearBtn.setAttribute('title', uiText(locale, 'searchClear'));
    closeBtn.setAttribute('aria-label', uiText(locale, 'searchClose'));
    closeBtn.setAttribute('title', uiText(locale, 'searchClose'));

    if (index) {
      ensureIndex(true);
      if (!panel.hidden) {
        runQuery(currentQuery);
      } else {
        renderDeferredBar();
      }
      if (focused) {
        const refreshedEntry = findEntryByFocus(index, focused.entry.layerId, focused.entry.focusKey);
        if (refreshedEntry) focused.entry = refreshedEntry;
      }
    }
    if (focused) {
      if (focused.mode === 'tooltip' && !pinnedEl.hidden) {
        renderPinnedTooltip(focused.entry, focused.layer);
      } else if (focused.mode === 'card' && !featureCardEl.hidden) {
        renderFeatureCard(focused.entry, focused.layer);
      }
    }
  }

  function onStyleChanged() {
    refreshHighlightStyle();
    if (focused && focused.mode === 'tooltip' && !pinnedEl.hidden) {
      renderPinnedTooltip(focused.entry, focused.layer);
    } else if (focused && focused.mode === 'card' && !featureCardEl.hidden) {
      renderFeatureCard(focused.entry, focused.layer);
    }
  }

  function onCityCardOpen(openedEntry) {
    // Prevent stacking right-side cards or showing stale highlight when another city card opens.
    if (!featureCardEl.hidden || !pinnedEl.hidden) {
      hideFeatureOverlays();
    }
    if (!focused) return;
    const focusedCardName = resolveCardMatchName(focused.entry);
    if (openedEntry && focusedCardName && cardMatch.matchField) {
      const openedCandidates = [
        openedEntry[cardMatch.matchField],
        openedEntry[`${cardMatch.matchField}_en`],
        cardMatch.matchField === 'name' ? openedEntry.label : null,
      ]
        .filter((v) => v !== undefined && v !== null)
        .map((v) => String(v).trim().toLowerCase());
      if (openedCandidates.includes(focusedCardName.toLowerCase()) && focused.mode === 'card') {
        return;
      }
    }
    if (!openedEntry || focused.mode !== 'card' || !focusedCardName) {
      clearHighlightOverlay();
      focused = null;
      updateUrlFocus(null);
      return;
    }
    // Different city card opened from map click: drop stale highlight on the previous feature.
    clearHighlightOverlay();
    focused = null;
    updateUrlFocus(null);
  }

  function hideOverlays() {
    hideFeatureOverlays();
  }

  async function handleInitialDeepLinks() {
    const params = new URLSearchParams(window.location.search);
    const rawFocus = params.get('focus');
    if (rawFocus) {
      const parsed = parseFocusParam(rawFocus);
      if (parsed) {
        await focusFeature(parsed.layerId, parsed.key, { animate: false, updateUrl: false });
      }
      return;
    }
    const rawQuery = params.get('q');
    if (rawQuery !== null && rawQuery !== '') {
      input.value = rawQuery;
      currentQuery = rawQuery;
      openSearch();
    }
  }

  /* --------------------------------------------------- event listeners */

  triggerBtn.addEventListener('click', () => {
    if (panel.hidden) openSearch();
    else closeSearch();
  });

  closeBtn.addEventListener('click', () => closeSearch());

  clearBtn.addEventListener('click', () => {
    input.value = '';
    currentQuery = '';
    runQuery('');
    input.focus({ preventScroll: true });
  });

  deferredBtn.addEventListener('click', () => {
    loadAllDeferredLayers();
  });

  pinnedCloseBtn.addEventListener('click', () => clearSearchHighlight());
  fcCloseBtn.addEventListener('click', () => clearSearchHighlight());
  pinnedCopyBtn.addEventListener('click', () => handleCopyLink(pinnedCopyBtn));
  fcCopyBtn.addEventListener('click', () => handleCopyLink(fcCopyBtn));

  input.addEventListener('input', () => {
    const val = input.value;
    clearBtn.hidden = !val;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (index && index.entries.length > 2000) {
      debounceTimer = setTimeout(() => {
        debounceTimer = 0;
        runQuery(val);
      }, 60);
    } else {
      runQuery(val);
    }
  });

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(activeIndex - 1);
    } else if (event.key === 'Enter') {
      const items = lastResult?.items || [];
      if (!items.length) return;
      event.preventDefault();
      const chosen = items[activeIndex >= 0 && activeIndex < items.length ? activeIndex : 0];
      const entry = chosen?.entry || chosen;
      if (entry) focusFeature(entry.layerId, entry.focusKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const isModK =
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      String(event.key || '').toLowerCase() === 'k';
    if (isModK) {
      event.preventDefault();
      openSearch();
      return;
    }
    if (
      event.key === '/' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !isEditableTarget(event.target)
    ) {
      event.preventDefault();
      openSearch();
      return;
    }
    if (event.key === 'Escape') {
      if (!panel.hidden) {
        event.preventDefault();
        closeSearch();
      } else if (!state.settingsOpen && (focused || !pinnedEl.hidden || !featureCardEl.hidden)) {
        clearSearchHighlight();
      }
    }
  });

  document.addEventListener('pointerdown', (event) => {
    if (panel.hidden) return;
    if (panel.contains(event.target) || triggerBtn.contains(event.target)) return;
    closeSearch({ focus: false });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPulse();
    else if (highlightHasPoint) startPulse();
  });

  map.on('move', schedulePinnedPosition);
  map.on('zoom', schedulePinnedPosition);
  map.on('rotate', schedulePinnedPosition);
  map.on('resize', schedulePinnedPosition);
  map.on('moveend', schedulePinnedPosition);

  updateText();

  return {
    open: openSearch,
    close: closeSearch,
    search: (query, opts = {}) => {
      if (opts.open) {
        input.value = String(query ?? '');
        openSearch();
        return lastResult;
      }
      return runQuery(query, opts);
    },
    focusFeature,
    clearHighlight: clearSearchHighlight,
    getFocusedFeature,
    updateText,
    onStyleChanged,
    onCityCardOpen,
    hideOverlays,
    raiseHighlight: raiseHighlightLayers,
    handleInitialDeepLinks,
  };
}
