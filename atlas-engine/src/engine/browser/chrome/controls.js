import { byId, uiText, localize, iconMarkup, compassMarkup } from '../ui.js';
import { isBasemapRasterLayer } from './layers-panel.js';
import { PROJECTIONS, projectionById, supportsBasemap } from '../projections.js';
import { ISOBATH_PRESET_DEPTHS_M, formatDepthLabel, parseCustomIsobaths } from '../overlays/isobath-labels.js';
import { isSeascapeProjectionSupported } from '../overlays/seascape.js';

/* --------------------------------------------------------- map chrome */

function graticuleStepForZoom(zoom) {
  if (zoom < 2.2) return 30;
  if (zoom < 3.5) return 10;
  if (zoom < 4.7) return 5;
  if (zoom < 6.2) return 2;
  if (zoom < 8.2) return 1;
  return 0.5;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeLonRanges(west, east) {
  if (!Number.isFinite(west) || !Number.isFinite(east) || east - west >= 360) return [[-180, 180]];
  let w = ((west + 180) % 360 + 360) % 360 - 180;
  let e = ((east + 180) % 360 + 360) % 360 - 180;
  if (e < w) return [[w, 180], [-180, e]];
  return [[w, e]];
}

function sampleLine(start, end, step, buildPoint) {
  const coords = [];
  for (let v = start; v < end - 1e-9; v += step) coords.push(buildPoint(v));
  coords.push(buildPoint(end));
  return coords;
}

function computeGraticuleWindow(map, step, projection) {
  const maxLat = 85;
  const zoom = map.getZoom();
  if (projection === 'globe') {
    if (zoom < 2.2) {
      return { south: -maxLat, north: maxLat, lonRanges: [[-180, 180]], dense: Math.min(3, step) };
    }
    const center = map.getCenter();
    const halfLat = clamp(105 / Math.max(0.5, Math.pow(2, zoom - 1)), step * 3, maxLat);
    const cosLat = Math.max(0.25, Math.cos((center.lat * Math.PI) / 180));
    const halfLon = clamp(135 / (Math.max(0.5, Math.pow(2, zoom - 1)) * cosLat), step * 4, 180);
    const south = clamp(center.lat - halfLat, -maxLat, maxLat);
    const north = clamp(center.lat + halfLat, -maxLat, maxLat);
    const lonRanges = halfLon >= 179.5 ? [[-180, 180]] : normalizeLonRanges(center.lng - halfLon, center.lng + halfLon);
    return { south, north, lonRanges, dense: Math.min(3, Math.max(0.5, step / 2)) };
  }
  try {
    const b = map.getBounds();
    const southRaw = b.getSouth();
    const northRaw = b.getNorth();
    const westRaw = b.getWest();
    const eastRaw = b.getEast();
    const latSpan = Math.max(step, northRaw - southRaw);
    const lonSpan = Math.max(step, eastRaw - westRaw);
    const padLat = Math.max(step * 2, latSpan * 0.15);
    const padLon = Math.max(step * 2, lonSpan * 0.15);
    const south = clamp(southRaw - padLat, -maxLat, maxLat);
    const north = clamp(northRaw + padLat, -maxLat, maxLat);
    const lonRanges = lonSpan + padLon * 2 >= 360
      ? [[-180, 180]]
      : normalizeLonRanges(westRaw - padLon, eastRaw + padLon);
    const dense = Math.max(step, Math.min(10, Math.max(latSpan, lonSpan) / 8));
    return { south, north, lonRanges, dense };
  } catch {
    return { south: -maxLat, north: maxLat, lonRanges: [[-180, 180]], dense: Math.max(step, 5) };
  }
}

function graticuleSignature(step, projection, win) {
  const q = (v) => (Math.round(v / step) * step).toFixed(1);
  const ranges = win.lonRanges.map(([w, e]) => `${q(w)}:${q(e)}`).join(',');
  return `${projection}|${step}|${q(win.south)}:${q(win.north)}|${ranges}`;
}

function buildGraticuleData(step, win) {
  const features = [];
  const { south, north, lonRanges, dense } = win;
  const seenMeridians = new Set();
  const latMin = Math.max(-85, south);
  const latMax = Math.min(85, north);
  const startLat = Math.max(-85, Math.ceil(latMin / step) * step);
  const endLat = Math.min(85, Math.floor(latMax / step) * step);

  for (const [west, east] of lonRanges) {
    const startLon = Math.max(-180, Math.ceil(west / step) * step);
    const endLon = Math.min(180, Math.floor(east / step) * step);
    for (let lon = startLon; lon <= endLon + 1e-9; lon += step) {
      const rounded = Number(lon.toFixed(4));
      if (seenMeridians.has(rounded)) continue;
      seenMeridians.add(rounded);
      features.push({
        type: 'Feature',
        properties: { axis: 'meridian', value: rounded },
        geometry: {
          type: 'LineString',
          coordinates: sampleLine(latMin, latMax, dense, (lat) => [rounded, Number(lat.toFixed(4))]),
        },
      });
    }
  }

  for (let lat = startLat; lat <= endLat + 1e-9; lat += step) {
    const rounded = Number(lat.toFixed(4));
    for (const [west, east] of lonRanges) {
      if (east <= west) continue;
      features.push({
        type: 'Feature',
        properties: { axis: 'parallel', value: rounded },
        geometry: {
          type: 'LineString',
          coordinates: sampleLine(west, east, dense, (lon) => [Number(lon.toFixed(4)), rounded]),
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

function formatScaleDistance(meters, locale) {
  const fmt = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 1 });
  if (meters >= 1000) return `${fmt.format(meters / 1000)} km`;
  return `${fmt.format(meters)} m`;
}

function formatLngLat(lngLat) {
  const fmt = (value, pos, neg) => `${Math.abs(value).toFixed(3)}°${value >= 0 ? pos : neg}`;
  return `${fmt(lngLat.lng, 'E', 'W')} · ${fmt(lngLat.lat, 'N', 'S')}`;
}

export function setupMapChrome({
  dispatch,
  map,
  doc,
  state,
  defaults,
  specGraticuleIds,
  styleOptions,
  getTokens,
  onStyle,
  onLayerVisibility,
  onSeascapeChange,
  onCustomIsobathsChange,
  getCustomIsobaths,
  hasBathymetry = false,
  refreshRaster,
  refreshBubbles,
  updateLabels,
}) {
  const app = byId('atlas-app');
  if (!app) return null;
  const reduceMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const initialCamera = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
  const hasSpecGraticule = specGraticuleIds.length > 0;
  const dynamicSourceId = 'atlas-src-graticule-dynamic';
  const dynamicLayerId = 'atlas-graticule-dynamic';
  let dynamicSig = null;
  let cachedMapRect = null;

  const controls = document.createElement('div');
  controls.id = 'atlas-map-controls';
  controls.className = 'atlas-map-controls';
  controls.setAttribute('role', 'group');
  controls.innerHTML = `
    <div class="atlas-control-stack">
      <button type="button" class="atlas-settings-btn" data-control="settings" aria-controls="atlas-settings-panel" aria-expanded="false" data-i18n-aria="settingsOpen" data-i18n-title="settings">
        ${iconMarkup('gear')}<span class="atlas-settings-label" data-i18n="settingsShort"></span>
      </button>
      <div class="atlas-control-group">
        <button type="button" class="atlas-ctrl atlas-compass" data-control="compass">${compassMarkup()}</button>
        <button type="button" class="atlas-ctrl" data-control="zoom-in" data-i18n-aria="zoomIn" data-i18n-title="zoomIn">${iconMarkup('plus')}</button>
        <button type="button" class="atlas-ctrl" data-control="zoom-out" data-i18n-aria="zoomOut" data-i18n-title="zoomOut">${iconMarkup('minus')}</button>
        <button type="button" class="atlas-ctrl" data-control="fullscreen">${iconMarkup('expand')}</button>
        <button type="button" class="atlas-ctrl" data-control="reset" data-i18n-aria="resetView" data-i18n-title="resetView">${iconMarkup('home')}</button>
      </div>
    </div>
    <div class="atlas-map-meta">
      <div class="atlas-scale" data-i18n-aria="scaleLabel" data-i18n-title="scaleLabel">
        <span class="atlas-scale-bar" aria-hidden="true"></span><span class="atlas-scale-label"></span>
      </div>
      <div class="atlas-coord" hidden data-i18n-aria="coordinatesLabel" data-i18n-title="coordinatesLabel"></div>
    </div>`;
  app.appendChild(controls);

  const panel = document.createElement('aside');
  panel.id = 'atlas-settings-panel';
  panel.className = 'atlas-settings-panel';
  panel.dataset.testid = 'atlas-settings';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'atlas-settings-title');
  panel.innerHTML = `
    <header class="atlas-settings-head">
      <div>
        <p class="atlas-kicker">MAP ATLAS</p>
        <h2 id="atlas-settings-title" class="atlas-settings-title" data-i18n="settings"></h2>
      </div>
      <button type="button" class="atlas-settings-close" data-control="settings-close" data-i18n-aria="closeSettings" data-i18n-title="closeSettings">${iconMarkup('close')}</button>
    </header>
    <section class="atlas-settings-section">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="projection"></h3>
        <p data-i18n="projectionHint"></p>
      </div>
      <div class="atlas-projection-options" role="group" data-i18n-aria="projection">
        ${PROJECTIONS.map(({ id, icon, labelKey }) => `
        <button type="button" class="atlas-projection-btn" data-projection="${id}">
          ${iconMarkup(icon)}
          <span class="atlas-projection-copy"><strong data-i18n="${labelKey}"></strong><small data-i18n="${labelKey}Sub"></small></span>
        </button>`).join('')}
      </div>
    </section>
    <section class="atlas-settings-section" data-section="basemap">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="basemap"></h3>
        <p data-i18n="basemapHint"></p>
      </div>
      <div class="atlas-basemap-grid" role="group" data-i18n-aria="styleGroup"></div>
      <div class="atlas-settings-subhead" data-basemap-layers-head>
        <h4 data-i18n="basemapLayers"></h4>
        <p data-i18n="basemapLayersHint"></p>
      </div>
      <div class="atlas-setting-rows" data-basemap-layers></div>
      <div class="atlas-isobath-box" data-isobath-box hidden>
        <div class="atlas-isobath-head">
          <strong data-i18n="isobathTitle"></strong>
          <button type="button" class="atlas-isobath-clear" data-control="isobath-clear" data-i18n="isobathClear" hidden></button>
        </div>
        <p class="atlas-isobath-hint" data-i18n="isobathHint"></p>
        <div class="atlas-isobath-presets" data-isobath-presets></div>
        <form class="atlas-isobath-form" data-isobath-form>
          <input type="text" class="atlas-isobath-input" data-isobath-input inputmode="decimal" autocomplete="off" spellcheck="false">
          <button type="submit" class="atlas-isobath-add" data-i18n="isobathAdd"></button>
        </form>
        <div class="atlas-isobath-active" data-isobath-active></div>
      </div>
    </section>
    <section class="atlas-settings-section">
      <div class="atlas-settings-section-head">
        <h3 data-i18n="mapElements"></h3>
      </div>
      <div class="atlas-setting-rows">
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong id="atlas-lbl-graticule" data-i18n="graticule"></strong><small id="atlas-hint-graticule" data-i18n="graticuleHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="graticule" aria-labelledby="atlas-lbl-graticule" aria-describedby="atlas-hint-graticule">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong id="atlas-lbl-compass" data-i18n="northArrow"></strong><small id="atlas-hint-compass" data-i18n="northArrowHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="compass" aria-labelledby="atlas-lbl-compass" aria-describedby="atlas-hint-compass">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong id="atlas-lbl-scale" data-i18n="scaleBar"></strong><small id="atlas-hint-scale" data-i18n="scaleBarHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="scale" aria-labelledby="atlas-lbl-scale" aria-describedby="atlas-hint-scale">
        </label>
        <label class="atlas-setting-row">
          <span class="atlas-setting-copy"><strong id="atlas-lbl-coords" data-i18n="coordinates"></strong><small id="atlas-hint-coords" data-i18n="coordinatesHint"></small></span>
          <input type="checkbox" class="atlas-switch" role="switch" data-setting="coords" aria-labelledby="atlas-lbl-coords" aria-describedby="atlas-hint-coords">
        </label>
      </div>
    </section>
    <footer class="atlas-settings-foot">
      <button type="button" class="atlas-settings-reset" data-control="reset-settings" data-i18n="resetSettings"></button>
    </footer>`;
  app.appendChild(panel);

  const settingsBtn = controls.querySelector('[data-control="settings"]');
  const compassBtn = controls.querySelector('[data-control="compass"]');
  const zoomInBtn = controls.querySelector('[data-control="zoom-in"]');
  const zoomOutBtn = controls.querySelector('[data-control="zoom-out"]');
  const fullscreenBtn = controls.querySelector('[data-control="fullscreen"]');
  const resetBtn = controls.querySelector('[data-control="reset"]');
  const closeBtn = panel.querySelector('[data-control="settings-close"]');
  const resetSettingsBtn = panel.querySelector('[data-control="reset-settings"]');
  const scaleEl = controls.querySelector('.atlas-scale');
  const scaleBarEl = controls.querySelector('.atlas-scale-bar');
  const scaleLabelEl = controls.querySelector('.atlas-scale-label');
  const coordEl = controls.querySelector('.atlas-coord');
  const basemapSection = panel.querySelector('[data-section="basemap"]');
  const basemapGrid = panel.querySelector('.atlas-basemap-grid');
  const projectionButtons = Array.from(panel.querySelectorAll('[data-projection]'));
  const basemapMode = doc.basemap?.mode || 'none';
  for (const btn of projectionButtons) {
    const projection = projectionById(btn.dataset.projection);
    if (!supportsBasemap(projection, basemapMode)) btn.disabled = true;
  }
  const switchEls = {
    graticule: panel.querySelector('[data-setting="graticule"]'),
    compass: panel.querySelector('[data-setting="compass"]'),
    scale: panel.querySelector('[data-setting="scale"]'),
    coords: panel.querySelector('[data-setting="coords"]'),
  };

  for (const option of styleOptions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'atlas-style-btn';
    btn.dataset.styleId = option.id;
    const tokens = option.tokens || {};
    btn.style.setProperty('--swatch-sea', tokens.sea || '#dfeaf0');
    btn.style.setProperty('--swatch-land', tokens.land || '#e9e5da');
    btn.style.setProperty('--swatch-accent', tokens.accent || '#0f6f7a');
    const swatch = document.createElement('span');
    swatch.className = 'atlas-style-swatch';
    if (tokens.line) swatch.style.borderColor = tokens.line;
    const copy = document.createElement('span');
    copy.className = 'atlas-style-copy';
    const titleEl = document.createElement('span');
    titleEl.className = 'atlas-style-title';
    copy.appendChild(titleEl);
    btn.append(swatch, copy);
    btn.addEventListener('click', () => onStyle(option.id));
    basemapGrid.appendChild(btn);
  }
  if (styleOptions.length <= 1 && basemapSection) basemapSection.hidden = true;

  const basemapLayersHead = panel.querySelector('[data-basemap-layers-head]');
  const basemapLayersHost = panel.querySelector('[data-basemap-layers]');
  const basemapLayerRows = [];
  for (const layer of doc.layers.filter(isBasemapRasterLayer)) {
    const safeId = String(layer.id).replace(/[^a-z0-9_-]/gi, '-');
    const lblId = `atlas-bm-lbl-${safeId}`;
    const hintId = `atlas-bm-hint-${safeId}`;
    const row = document.createElement('label');
    row.className = 'atlas-setting-row';
    const copy = document.createElement('span');
    copy.className = 'atlas-setting-copy';
    const titleEl = document.createElement('strong');
    titleEl.id = lblId;
    titleEl.textContent = localize(layer.title || layer.legend?.title || layer.id, state.locale, state.defaultLocale);
    const hint = document.createElement('small');
    hint.id = hintId;
    hint.textContent = localize(layer.description || '', state.locale, state.defaultLocale);
    copy.append(titleEl, hint);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'atlas-switch';
    input.setAttribute('role', 'switch');
    input.dataset.layerToggle = layer.id;
    input.setAttribute('aria-labelledby', lblId);
    input.setAttribute('aria-describedby', hintId);
    input.checked = state.visibility[layer.id] !== false;
    input.addEventListener('change', () => onLayerVisibility(layer.id, input.checked));
    row.append(copy, input);
    basemapLayersHost.appendChild(row);
    basemapLayerRows.push({ layer, titleEl, hint, input });
  }
  let seascapeInput = null;
  let seascapeHintEl = null;
  let seascapeDegraded = false;
  if (typeof onSeascapeChange === 'function') {
    const row = document.createElement('label');
    row.className = 'atlas-setting-row';
    row.dataset.seascapeRow = 'true';
    const copy = document.createElement('span');
    copy.className = 'atlas-setting-copy';
    const titleEl = document.createElement('strong');
    titleEl.id = 'atlas-lbl-seascape';
    titleEl.dataset.i18n = 'seascapeTitle';
    seascapeHintEl = document.createElement('small');
    seascapeHintEl.id = 'atlas-hint-seascape';
    copy.append(titleEl, seascapeHintEl);
    seascapeInput = document.createElement('input');
    seascapeInput.type = 'checkbox';
    seascapeInput.className = 'atlas-switch';
    seascapeInput.setAttribute('role', 'switch');
    seascapeInput.dataset.setting = 'seascape';
    seascapeInput.setAttribute('aria-labelledby', 'atlas-lbl-seascape');
    seascapeInput.setAttribute('aria-describedby', 'atlas-hint-seascape');
    seascapeInput.checked = Boolean(state.seascape);
    seascapeInput.addEventListener('change', () => onSeascapeChange(seascapeInput.checked));
    row.append(copy, seascapeInput);
    basemapLayersHost.appendChild(row);
  }
  if (!basemapLayerRows.length && !seascapeInput) {
    if (basemapLayersHead) basemapLayersHead.hidden = true;
    if (basemapLayersHost) basemapLayersHost.hidden = true;
  } else if (basemapSection) {
    basemapSection.hidden = false;
  }

  const isobathBox = panel.querySelector('[data-isobath-box]');
  const isobathPresetsEl = panel.querySelector('[data-isobath-presets]');
  const isobathForm = panel.querySelector('[data-isobath-form]');
  const isobathInput = panel.querySelector('[data-isobath-input]');
  const isobathActiveEl = panel.querySelector('[data-isobath-active]');
  const isobathClearBtn = panel.querySelector('[data-control="isobath-clear"]');

  function readIsobaths() {
    return typeof getCustomIsobaths === 'function' ? getCustomIsobaths() : parseCustomIsobaths(state.isobaths);
  }

  function syncSeascapeUi(status) {
    if (status && typeof status.degraded === 'boolean') seascapeDegraded = status.degraded;
    if (!seascapeInput || !seascapeHintEl) return;
    const supported = isSeascapeProjectionSupported(state.projection);
    seascapeInput.checked = Boolean(state.seascape);
    seascapeInput.disabled = !supported;
    if (!supported) seascapeHintEl.textContent = uiText(state.locale, 'seascapeUnsupported');
    else if (seascapeDegraded && state.seascape) seascapeHintEl.textContent = uiText(state.locale, 'seascapeDegraded');
    else seascapeHintEl.textContent = uiText(state.locale, 'seascapeHint');
    if (isobathBox && typeof onCustomIsobathsChange === 'function') {
      isobathBox.hidden = !(hasBathymetry || state.seascape);
    }
  }

  function renderIsobathControls() {
    if (!isobathBox || typeof onCustomIsobathsChange !== 'function') return;
    isobathBox.hidden = !(hasBathymetry || state.seascape);
    const active = readIsobaths();
    const activeSet = new Set(active);
    if (isobathInput) isobathInput.placeholder = uiText(state.locale, 'isobathPlaceholder');
    if (isobathClearBtn) isobathClearBtn.hidden = active.length === 0;
    if (isobathPresetsEl) {
      isobathPresetsEl.replaceChildren();
      for (const depth of ISOBATH_PRESET_DEPTHS_M) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `atlas-isobath-chip${activeSet.has(depth) ? ' is-active' : ''}`;
        btn.setAttribute('aria-pressed', activeSet.has(depth) ? 'true' : 'false');
        btn.textContent = formatDepthLabel(depth);
        btn.addEventListener('click', () => {
          const current = readIsobaths();
          const next = current.includes(depth) ? current.filter((v) => v !== depth) : [...current, depth];
          onCustomIsobathsChange(next);
          renderIsobathControls();
        });
        isobathPresetsEl.appendChild(btn);
      }
    }
    if (isobathActiveEl) {
      isobathActiveEl.replaceChildren();
      for (const depth of active) {
        const label = formatDepthLabel(depth);
        const pill = document.createElement('span');
        pill.className = 'atlas-isobath-pill';
        const txt = document.createElement('span');
        txt.textContent = label;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'atlas-isobath-pill-rm';
        rm.setAttribute('aria-label', uiText(state.locale, 'isobathRemove', label));
        rm.textContent = '×';
        rm.addEventListener('click', () => {
          const next = readIsobaths().filter((v) => v !== depth);
          onCustomIsobathsChange(next);
          renderIsobathControls();
        });
        pill.append(txt, rm);
        isobathActiveEl.appendChild(pill);
      }
    }
  }

  if (isobathForm && isobathInput && typeof onCustomIsobathsChange === 'function') {
    isobathForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const parsed = parseCustomIsobaths(isobathInput.value);
      if (!parsed.length) return;
      const merged = parseCustomIsobaths([...readIsobaths(), ...parsed]);
      isobathInput.value = '';
      onCustomIsobathsChange(merged);
      renderIsobathControls();
    });
  }
  if (isobathClearBtn && typeof onCustomIsobathsChange === 'function') {
    isobathClearBtn.addEventListener('click', () => {
      onCustomIsobathsChange([]);
      renderIsobathControls();
    });
  }

  function syncSwitch(name, value) {
    const el = switchEls[name];
    if (el) el.checked = Boolean(value);
  }

  function updateCompass() {
    const bearing = Number(map.getBearing()) || 0;
    const rotor = compassBtn.querySelector('.atlas-compass-rotor');
    if (rotor) rotor.style.transform = `rotate(${-bearing}deg)`;
    compassBtn.dataset.bearing = String(Math.round(bearing));
    const label = uiText(state.locale, 'compassLabel', Math.round(((bearing % 360) + 360) % 360));
    compassBtn.setAttribute('aria-label', label);
    compassBtn.setAttribute('title', label);
  }

  function updateFullscreen() {
    const active = Boolean(document.fullscreenElement);
    fullscreenBtn.innerHTML = iconMarkup(active ? 'collapse' : 'expand');
    const key = active ? 'exitFullscreen' : 'fullscreen';
    fullscreenBtn.setAttribute('aria-label', uiText(state.locale, key));
    fullscreenBtn.setAttribute('title', uiText(state.locale, key));
  }

  function updateZoomButtons() {
    const zoom = map.getZoom();
    const maxZoom = Number.isFinite(doc.spec.view.maxZoom) ? doc.spec.view.maxZoom : 22;
    const minZoom = Number.isFinite(doc.spec.view.minZoom) ? doc.spec.view.minZoom : 0;
    zoomInBtn.disabled = zoom >= maxZoom - 0.01;
    zoomOutBtn.disabled = zoom <= minZoom + 0.01;
  }

  function updateCoordPlaceholder() {
    if (!state.coordinates) return;
    if (!coordEl.textContent) coordEl.textContent = '—';
  }

  function readMapSize() {
    if (cachedMapRect && cachedMapRect.width > 0 && cachedMapRect.height > 0) return cachedMapRect;
    const rect = map.getContainer().getBoundingClientRect();
    cachedMapRect = { width: rect.width, height: rect.height };
    return cachedMapRect;
  }

  function updateScaleBar() {
    if (!state.scaleBar) return;
    try {
      const size = readMapSize();
      const cx = size.width / 2;
      const cy = size.height / 2;
      const target = Math.min(96, Math.max(48, size.width * 0.25));
      const a = map.unproject([cx - target / 2, cy]);
      const b = map.unproject([cx + target / 2, cy]);
      const wrapped = !Number.isFinite(a?.lng) || !Number.isFinite(b?.lng) || Math.abs(b.lng - a.lng) > 180;
      let meters = !wrapped && typeof map.distance === 'function' ? map.distance(a, b) : 0;
      if (!Number.isFinite(meters) || meters <= 0 || meters > 20_000_000) {
        const p = map.getCenter ? map.getCenter() : map.unproject([cx, cy]);
        const lat = Number.isFinite(p?.lat) ? p.lat : 0;
        const mpp = (156543.03392 * Math.max(0.05, Math.cos((lat * Math.PI) / 180))) / Math.pow(2, map.getZoom());
        meters = mpp * target;
      }
      if (!Number.isFinite(meters) || meters <= 0) {
        scaleEl.hidden = true;
        return;
      }
      const pow = Math.pow(10, Math.floor(Math.log10(meters)));
      const candidates = [1, 2, 5, 10].map((k) => k * pow);
      let nice = candidates[0];
      for (const candidate of candidates) {
        if (candidate <= meters * 1.001) nice = candidate;
      }
      const px = Math.max(28, Math.min(130, (nice / meters) * target));
      scaleBarEl.style.width = `${px.toFixed(1)}px`;
      scaleLabelEl.textContent = formatScaleDistance(nice, state.locale);
      scaleEl.hidden = false;
    } catch {
      scaleEl.hidden = true;
    }
  }

  function updateStyleButtons() {
    for (const button of basemapGrid.querySelectorAll('.atlas-style-btn')) {
      const option = styleOptions.find((item) => item.id === button.dataset.styleId);
      const active = button.dataset.styleId === state.style;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (option) {
        const titleEl = button.querySelector('.atlas-style-title');
        if (titleEl) titleEl.textContent = localize(option.title, state.locale, state.defaultLocale) || option.id;
        const description = localize(option.description, state.locale, state.defaultLocale);
        if (description) button.title = description;
      }
    }
    basemapGrid.setAttribute('aria-label', uiText(state.locale, 'styleGroup'));
  }

  function updateProjectionButtons() {
    for (const btn of projectionButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.projection === state.projection ? 'true' : 'false');
      if (btn.disabled) btn.title = uiText(state.locale, 'projectionUnavailable');
    }
    document.documentElement.dataset.projection = state.projection;
  }

  function refreshAfterViewChange() {
    if (refreshBubbles) refreshBubbles();
    if (updateLabels) updateLabels();
    updateScaleBar();
    updateZoomButtons();
  }

  function setProjection(projection, opts = {}) {
    const spec = projectionById(projection);
    if (!spec) return false;
    if (!supportsBasemap(spec, basemapMode)) return false;
    const changed = state.projection !== projection;
    if (changed || opts.force) {
      try {
        map.setProjection({ type: spec.mapLibre });
      } catch (error) {
        console.warn('[atlas] projection switch failed', error);
        return false;
      }
      dispatch('projection', projection, opts);
      if (refreshRaster) refreshRaster(projection);
    }
    updateProjectionButtons();
    syncSeascapeUi();
    document.documentElement.dataset.projection = projection;
    if (!hasSpecGraticule && state.graticule) ensureDynamicGraticule(true);
    requestAnimationFrame(refreshAfterViewChange);
    if (typeof map.once === 'function') map.once('idle', refreshAfterViewChange);
    return true;
  }

  function ensureDynamicGraticule(force = false) {
    if (hasSpecGraticule || !state.graticule) return;
    const source = map.getSource(dynamicSourceId);
    if (!source || typeof source.setData !== 'function') return;
    const step = graticuleStepForZoom(map.getZoom());
    const win = computeGraticuleWindow(map, step, state.projection);
    const sig = graticuleSignature(step, state.projection, win);
    if (!force && sig === dynamicSig) return;
    dynamicSig = sig;
    source.setData(buildGraticuleData(step, win));
  }

  function setGraticule(enabled, opts = {}) {
    const next = Boolean(enabled);
    dispatch('graticule', next, opts);
    if (hasSpecGraticule) {
      for (const layerId of specGraticuleIds) onLayerVisibility(layerId, next);
    } else {
      if (map.getLayer(dynamicLayerId)) {
        map.setLayoutProperty(dynamicLayerId, 'visibility', next ? 'visible' : 'none');
      }
      if (next) ensureDynamicGraticule(true);
    }
    syncSwitch('graticule', next);
    return true;
  }

  function setNorthArrow(enabled, opts = {}) {
    dispatch('northArrow', Boolean(enabled), opts);
    compassBtn.hidden = !state.northArrow;
    syncSwitch('compass', state.northArrow);
    return true;
  }

  function setScaleBar(enabled, opts = {}) {
    dispatch('scaleBar', Boolean(enabled), opts);
    scaleEl.hidden = !state.scaleBar;
    syncSwitch('scale', state.scaleBar);
    if (state.scaleBar) updateScaleBar();
    return true;
  }

  function setCoordinates(enabled, opts = {}) {
    dispatch('coordinates', Boolean(enabled), opts);
    coordEl.hidden = !state.coordinates;
    if (state.coordinates) updateCoordPlaceholder();
    syncSwitch('coords', state.coordinates);
    return true;
  }

  function setPanelOpen(open, opts = {}) {
    const next = Boolean(open);
    if (next) window.__atlas?.closeCityCard?.();
    dispatch('settingsOpen', next);
    panel.hidden = !next;
    settingsBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    controls.classList.toggle('is-panel-open', next);
    if (next) {
      if (opts.focus !== false) closeBtn.focus({ preventScroll: true });
    } else if (opts.focus !== false) {
      settingsBtn.focus({ preventScroll: true });
    }
  }

  function updateText() {
    for (const root of [controls, panel]) {
      root.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = uiText(state.locale, el.dataset.i18n);
      });
      root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
        el.setAttribute('aria-label', uiText(state.locale, el.dataset.i18nAria));
      });
      root.querySelectorAll('[data-i18n-title]').forEach((el) => {
        el.setAttribute('title', uiText(state.locale, el.dataset.i18nTitle));
      });
    }
    controls.setAttribute('aria-label', uiText(state.locale, 'mapControls'));
    for (const row of basemapLayerRows) {
      row.titleEl.textContent = localize(row.layer.title || row.layer.legend?.title || row.layer.id, state.locale, state.defaultLocale);
      row.hint.textContent = localize(row.layer.description || '', state.locale, state.defaultLocale);
      row.input.checked = state.visibility[row.layer.id] !== false;
    }
    updateStyleButtons();
    updateProjectionButtons();
    syncSeascapeUi();
    renderIsobathControls();
    updateCompass();
    updateFullscreen();
    updateScaleBar();
    updateCoordPlaceholder();
    if (state.coordinates && coordEl.textContent === '—') {
      coordEl.setAttribute('title', uiText(state.locale, 'coordinatesEmpty'));
    }
  }

  function onStyleChanged(styleId, opts = {}) {
    updateStyleButtons();
    const tokens = getTokens();
    if (!hasSpecGraticule && map.getLayer(dynamicLayerId)) {
      map.setPaintProperty(dynamicLayerId, 'line-color', tokens.muted || tokens.boundary || '#8a9ca6');
      map.setPaintProperty(dynamicLayerId, 'line-opacity', 0.34);
    }
  }

  function resetSettings() {
    setProjection(defaults.projection, { silent: true });
    onStyle(defaults.style, { silent: true });
    setGraticule(defaults.graticule, { silent: true });
    setNorthArrow(defaults.northArrow, { silent: true });
    setScaleBar(defaults.scaleBar, { silent: true });
    setCoordinates(defaults.coordinates, { silent: true });
    if (typeof onSeascapeChange === 'function') onSeascapeChange(Boolean(defaults.seascape), { silent: true });
    if (typeof onCustomIsobathsChange === 'function') onCustomIsobathsChange(parseCustomIsobaths(defaults.isobaths || ''), { silent: true });
    syncSeascapeUi();
    renderIsobathControls();
    try {
      const url = new URL(window.location.href);
      for (const key of ['projection', 'style', 'graticule', 'compass', 'scale', 'coords', 'seascape', 'isobaths']) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* ignore */
    }
  }

  if (!hasSpecGraticule) {
    map.addSource(dynamicSourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: dynamicLayerId,
      type: 'line',
      source: dynamicSourceId,
      layout: { visibility: 'none' },
      paint: {
        'line-color': (getTokens().muted || getTokens().boundary) !== undefined ? getTokens().muted || getTokens().boundary : '#8a9ca6',
        'line-width': 0.65,
        'line-opacity': 0.34,
      },
    });
  }

  const scheduleScale = (() => {
    let scheduled = false;
    return () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        updateScaleBar();
        updateZoomButtons();
        updateCompass();
      });
    };
  })();

  settingsBtn.addEventListener('click', () => setPanelOpen(panel.hidden));
  closeBtn.addEventListener('click', () => setPanelOpen(false));
  resetSettingsBtn.addEventListener('click', resetSettings);
  compassBtn.addEventListener('click', () => {
    map.easeTo({ bearing: 0, pitch: 0, duration: reduceMotion() ? 0 : 360 });
  });
  zoomInBtn.addEventListener('click', () => map.zoomIn({ duration: reduceMotion() ? 0 : 220 }));
  zoomOutBtn.addEventListener('click', () => map.zoomOut({ duration: reduceMotion() ? 0 : 220 }));
  resetBtn.addEventListener('click', () => {
    map.easeTo({
      center: initialCamera.center,
      zoom: initialCamera.zoom,
      bearing: initialCamera.bearing,
      pitch: initialCamera.pitch,
      duration: reduceMotion() ? 0 : 420,
    });
  });
  fullscreenBtn.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (app.requestFullscreen) await app.requestFullscreen();
    } catch {
      /* user agent may reject fullscreen */
    }
  });
  if (typeof app.requestFullscreen !== 'function') fullscreenBtn.hidden = true;
  document.addEventListener('fullscreenchange', updateFullscreen);

  for (const btn of projectionButtons) {
    btn.addEventListener('click', () => setProjection(btn.dataset.projection));
  }
  switchEls.graticule.addEventListener('change', () => setGraticule(switchEls.graticule.checked));
  switchEls.compass.addEventListener('change', () => setNorthArrow(switchEls.compass.checked));
  switchEls.scale.addEventListener('change', () => setScaleBar(switchEls.scale.checked));
  switchEls.coords.addEventListener('change', () => setCoordinates(switchEls.coords.checked));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) setPanelOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (panel.hidden) return;
    if (panel.contains(event.target) || controls.contains(event.target)) return;
    setPanelOpen(false, { focus: false });
  });

  map.on('move', scheduleScale);
  map.on('zoom', scheduleScale);
  map.on('rotate', scheduleScale);
  map.on('resize', scheduleScale);
  map.on('moveend', () => {
    updateZoomButtons();
    updateCompass();
    updateScaleBar();
    if (!hasSpecGraticule && state.graticule) ensureDynamicGraticule();
  });
  map.on('mousemove', (event) => {
    if (state.coordinates && event?.lngLat) coordEl.textContent = formatLngLat(event.lngLat);
  });
  map.on('mouseout', () => {
    if (state.coordinates) coordEl.textContent = '—';
  });

  let resizeObserver = null;
  const syncMobileControlsPosition = () => {
    if (window.innerWidth > 700) {
      controls.style.removeProperty('--atlas-controls-top');
      return;
    }
    const titleCard = document.querySelector('.atlas-title-card');
    if (!titleCard) return;
    const gap = 8;
    const top = Math.max(76, Math.round(titleCard.getBoundingClientRect().bottom + gap));
    controls.style.setProperty('--atlas-controls-top', `${top}px`);
  };
  if (typeof ResizeObserver === 'function') {
    const titleCard = document.querySelector('.atlas-title-card');
    const mapContainer = map.getContainer();
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === mapContainer) {
          cachedMapRect = { width: entry.contentRect.width, height: entry.contentRect.height };
        }
      }
      syncMobileControlsPosition();
    });
    if (titleCard) resizeObserver.observe(titleCard);
    if (mapContainer) resizeObserver.observe(mapContainer);
  }
  window.addEventListener('resize', syncMobileControlsPosition);

  updateProjectionButtons();
  updateText();
  setNorthArrow(state.northArrow, { silent: true });
  setScaleBar(state.scaleBar, { silent: true });
  setCoordinates(state.coordinates, { silent: true });
  syncSwitch('graticule', state.graticule);
  if (hasSpecGraticule) {
    for (const layerId of specGraticuleIds) onLayerVisibility(layerId, state.graticule);
  } else {
    const layer = map.getLayer(dynamicLayerId);
    if (layer) map.setLayoutProperty(dynamicLayerId, 'visibility', state.graticule ? 'visible' : 'none');
    if (state.graticule) ensureDynamicGraticule(true);
  }
  updateCompass();
  updateFullscreen();
  updateZoomButtons();
  updateScaleBar();
  syncMobileControlsPosition();

  return {
    setProjection,
    setGraticule,
    setNorthArrow,
    setScaleBar,
    setCoordinates,
    setPanelOpen,
    syncSeascapeUi,
    renderIsobathControls,
    updateText,
    updateStyleButtons,
    onStyleChanged,
    resetSettings,
  };
}
