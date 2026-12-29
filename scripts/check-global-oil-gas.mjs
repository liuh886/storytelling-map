#!/usr/bin/env node
/*
 * Browser checks for the global oil & gas map page (global-oil-gas/index.html):
 * legend layer toggles actually hide/show MapLibre layers and restore state,
 * style/language switches work, tooltips appear on hover, page stays offline.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../atlas-engine/node_modules/playwright-core/index.mjs';
import { startStaticServer } from '../atlas-engine/src/engine/serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [];
const add = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const server = await startStaticServer(process.env.ATLAS_WEB_DIR || ROOT);
const pagePath = process.env.ATLAS_WEB_DIR ? '/index.html' : '/global-oil-gas/index.html';
const browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome', headless: true, args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const external = [];
  const failed = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push('console: ' + message.text()); });
  page.on('requestfailed', (request) => failed.push(request.url()));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname !== '127.0.0.1' && !request.url().startsWith('data:')) external.push(request.url());
  });

  const res = await page.goto(`${server.url}${pagePath}`, { waitUntil: 'load', timeout: 60000 });
  add('global map responds 200', res && res.status() === 200);
  await page.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await page.waitForTimeout(800);

  const initial = await page.evaluate(() => ({
    title: document.getElementById('atlas-title')?.textContent || '',
    subtitle: document.getElementById('atlas-subtitle')?.textContent || '',
    legendItems: document.querySelectorAll('.atlas-legend-list li').length,
    toggles: [...document.querySelectorAll('input[data-layer-toggle]')].map((el) => el.dataset.layerToggle),
    styleButtons: document.querySelectorAll('.atlas-style-btn').length,
    toolbarControls: [...document.querySelectorAll('.atlas-map-controls [data-control]')].map((el) => el.dataset.control),
    compassHidden: document.querySelector('[data-control="compass"]')?.hidden,
    scaleLabel: document.querySelector('.atlas-scale-label')?.textContent || '',
    layers: window.__atlas.doc.layers.map((l) => [l.id, l.recipe, l.toggleable]),
    defaultVisibility: window.__atlas.getLayerVisibility(),
    styles: window.__atlas.getStyles().length,
    projections: window.__atlas.getProjections().length,
    expectedRows: window.__atlas.doc.layers.filter(layer =>
      layer.role ? !['graticule', 'basemap'].includes(layer.role) : !['graticule', 'bathymetry'].includes(layer.id)).length,
    expectedLegend: window.__atlas.doc.layers.reduce((total, layer) => {
      if (layer.legend?.visible === false) return total;
      const legend = layer.layerLegend || {};
      const missing = window.__atlas.doc.spec.legend?.showNoData !== false && legend.missing > 0 && legend.noDataColor;
      return total + (legend.items?.length || 0) + (missing ? 1 : 0);
    }, 0),
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    legendBox: (() => { const r = document.querySelector('.atlas-legend').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; })(),
  }));
  add('title & subtitle match global energy map', /全球海陆油气与能源态势图/.test(initial.title) && /EEZ/.test(initial.subtitle) && /GEM/.test(initial.subtitle), initial.title);
  const expectedToggles = [
    'bathymetry', 'countries',
    'oil-gas-basins', 'eez-boundaries', 'oil-gas-license-blocks',
    'night-lights', 'carbon-intensity', 'oil-gas', 'tz-shallow',
    'onshore-oil-gas', 'offshore-platforms', 'emodnet-installations',
    'geothermal', 'ccs', 'carbon-flows', 'ocean-wind', 'ocean-currents',
  ];
  add('core global layers exposed', initial.toggles.length === initial.expectedRows + 1 && expectedToggles.every((id) => initial.toggles.includes(id)), initial.toggles.join(', '));
  add('hidden overlay layers default off', [
    'oil-gas-basins', 'oil-gas-license-blocks', 'night-lights', 'carbon-intensity',
    'onshore-oil-gas', 'emodnet-installations', 'carbon-flows', 'ocean-wind', 'ocean-currents',
  ].every((id) => initial.defaultVisibility[id] === false) && initial.defaultVisibility['oil-gas'] === true && initial.defaultVisibility['eez-boundaries'] === true && initial.defaultVisibility['offshore-platforms'] === true, JSON.stringify(initial.defaultVisibility));
  add('legend matches planned swatches and panel fits', initial.legendItems === initial.expectedLegend && initial.overflowX <= 1, `${initial.legendItems} items · layer panel ${initial.legendBox.top}-${initial.legendBox.bottom}`);
  add('registered style buttons exposed in settings', initial.styleButtons === initial.styles);
  add('map toolbar exposes settings, compass, zoom, fullscreen and reset', ['settings', 'compass', 'zoom-in', 'zoom-out', 'fullscreen', 'reset'].every((id) => initial.toolbarControls.includes(id)) && initial.compassHidden === false && initial.scaleLabel.trim().length > 0, `${initial.toolbarControls.join(', ')} · scale ${initial.scaleLabel}`);
  add('raster + polygons + symbols stack built', initial.layers.some((l) => l[1] === 'raster') && initial.layers.some((l) => l[1] === 'polygons') && initial.layers.some((l) => l[1] === 'symbols'), JSON.stringify(initial.layers.map((l) => l[0])));

  // Toggle each layer and verify MapLibre layer visibility + state, then restore.
  const toggleProof = {};
  const probesByLayer = {
    bathymetry: ['atlas-raster-bathymetry'],
    countries: ['atlas-fill-countries-0', 'atlas-outline-countries-0'],
    'oil-gas-basins': ['atlas-fill-oil-gas-basins-0', 'atlas-outline-oil-gas-basins-0'],
    'eez-boundaries': ['atlas-line-eez-boundaries-0'],
    'oil-gas-license-blocks': ['atlas-fill-oil-gas-license-blocks-0', 'atlas-outline-oil-gas-license-blocks-0'],
    'night-lights': ['atlas-raster-night-lights'],
    'carbon-intensity': ['atlas-fill-carbon-intensity', 'atlas-outline-carbon-intensity'],
    'oil-gas': ['atlas-symbol-oil-gas-0', 'atlas-symbol-oil-gas-1'],
    'tz-shallow': ['atlas-raster-tz-shallow'],
    'onshore-oil-gas': ['atlas-symbol-onshore-oil-gas-0', 'atlas-symbol-onshore-oil-gas-1'],
    'offshore-platforms': ['atlas-symbol-offshore-platforms-0', 'atlas-symbol-offshore-platforms-1'],
    'emodnet-installations': ['atlas-symbol-emodnet-installations-0', 'atlas-symbol-emodnet-installations-1'],
    geothermal: ['atlas-symbol-geothermal-0', 'atlas-symbol-geothermal-1'],
    ccs: ['atlas-symbol-ccs-0', 'atlas-symbol-ccs-1'],
    'carbon-flows': ['atlas-line-carbon-flows-0', 'atlas-line-carbon-flows-1', 'atlas-line-carbon-flows-2', 'atlas-line-carbon-flows-3', 'atlas-flow-glow-carbon-flows', 'atlas-flow-dot-carbon-flows'],
    'ocean-wind': ['atlas-line-ocean-wind-0', 'atlas-line-ocean-wind-1', 'atlas-flow-glow-ocean-wind', 'atlas-flow-dot-ocean-wind'],
    'ocean-currents': ['atlas-line-ocean-currents-0', 'atlas-line-ocean-currents-1', 'atlas-flow-glow-ocean-currents', 'atlas-flow-dot-ocean-currents'],
  };
  for (const id of initial.toggles) {
    toggleProof[id] = await page.evaluate(async ({ layerId, probes }) => {
      const input = document.querySelector(`input[data-layer-toggle="${layerId}"]`);
      const before = window.__atlas.getLayerVisibility()[layerId];
      input.click();
      await new Promise((r) => setTimeout(r, 180));
      const after = window.__atlas.getLayerVisibility()[layerId];
      const map = window.__atlas.map;
      const visibility = probes.map((layer) => (map.getLayer(layer) ? map.getLayoutProperty(layer, 'visibility') : 'missing'));
      input.click();
      await new Promise((r) => setTimeout(r, 180));
      const restored = window.__atlas.getLayerVisibility()[layerId];
      const restoredVisibility = probes.map((layer) => (map.getLayer(layer) ? map.getLayoutProperty(layer, 'visibility') : 'missing'));
      return { before, after, visibility, restored, restoredVisibility, probes };
    }, { layerId: id, probes: probesByLayer[id] || [] });
    const proof = toggleProof[id];
    const expectedOff = proof.after ? 'visible' : 'none';
    const expectedRestored = proof.before ? 'visible' : 'none';
    const ok = proof.before !== proof.after && proof.after === !proof.before &&
      proof.restored === proof.before &&
      proof.visibility.every((v) => v === expectedOff) &&
      proof.restoredVisibility.every((v) => v === expectedRestored);
    add(`toggle ${id} switches and restores map layer`, ok, JSON.stringify(proof));
  }

  const flowAnim = await page.evaluate(async () => {
    const api = window.__atlas;
    api.setLayerVisibility('carbon-flows', true);
    api.setLayerVisibility('ocean-wind', true);
    await api.whenLayersReady();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const source = api.map.getSource('atlas-src-flow-carbon-flows');
    const first = await source.getData();
    const before = first.features[0]?.geometry.coordinates;
    await new Promise((resolve) => setTimeout(resolve, 450));
    const second = await source.getData();
    const after = second.features[0]?.geometry.coordinates;
    const wind = await api.map.getSource('atlas-src-flow-ocean-wind').getData();
    api.setLayerVisibility('carbon-flows', false);
    api.setLayerVisibility('ocean-wind', false);
    return {
      carbonFeatures: first.features.length,
      windFeatures: wind.features.length,
      moved: Boolean(before && after && (before[0] !== after[0] || before[1] !== after[1])),
      before,
      after,
    };
  });
  add('carbon & weather flow particles animate along paths', flowAnim.carbonFeatures > 0 && flowAnim.windFeatures > 0 && flowAnim.moved, JSON.stringify(flowAnim));

  // Settings panel: projection, basemap, graticule, north arrow, scale, coords.
  await page.click('[data-control="settings"]');
  await page.waitForTimeout(200);
  const panelState = await page.evaluate(() => {
    const panel = document.getElementById('atlas-settings-panel');
    const rect = panel.getBoundingClientRect();
    const gear = document.querySelector('[data-control="settings"]').getBoundingClientRect();
    return {
      opened: panel && !panel.hidden && document.querySelector('[data-control="settings"]').getAttribute('aria-expanded') === 'true',
      projectionButtons: panel.querySelectorAll('[data-projection]').length,
      styleButtons: panel.querySelectorAll('.atlas-style-btn').length,
      switches: panel.querySelectorAll('.atlas-switch').length,
      withinViewport: rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0 && rect.bottom <= window.innerHeight,
      clearsGear: rect.right <= gear.left,
      scrollable: panel.scrollHeight > panel.clientHeight ? getComputedStyle(panel).overflowY : 'fits',
    };
  });
  add('settings button opens map settings panel', panelState.opened && panelState.projectionButtons === initial.projections && panelState.styleButtons === initial.styles && panelState.switches === 6 && panelState.withinViewport && panelState.clearsGear && ['auto', 'scroll', 'fits'].includes(panelState.scrollable), JSON.stringify(panelState));

  const projSwitch = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const map = window.__atlas.map;
    document.querySelector('[data-projection="globe"]').click();
    await sleep(350);
    const globe = { state: window.__atlas.getProjection(), map: map.getProjection()?.type || '' };
    document.querySelector('[data-projection="mercator"]').click();
    await sleep(350);
    const mercator = { state: window.__atlas.getProjection(), map: map.getProjection()?.type || '' };
    return { globe, mercator };
  });
  add('projection switches to globe and back', projSwitch.globe.state === 'globe' && projSwitch.globe.map === 'globe' && projSwitch.mercator.state === 'mercator' && projSwitch.mercator.map === 'mercator', JSON.stringify(projSwitch));

  const customProj = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const map = window.__atlas.map;
    const out = {};
    for (const [id, type, suffix] of [
      ['equirectangular', 'atlas:equirectangular', '.equirectangular.webp'],
      ['equal-area', 'atlas:equal-area', '.equal-area.webp'],
    ]) {
      document.querySelector(`[data-projection="${id}"]`).click();
      await sleep(450);
      const source = map.getSource('atlas-src-bathymetry');
      out[id] = {
        state: window.__atlas.getProjection(),
        mapType: map.getProjection()?.type || '',
        raster: source?.options?.url || '',
        hasSuffix: String(source?.options?.url || '').includes(suffix),
      };
    }
    document.querySelector('[data-projection="mercator"]').click();
    await sleep(450);
    out.mercator = {
      state: window.__atlas.getProjection(),
      mapType: map.getProjection()?.type || '',
      raster: map.getSource('atlas-src-bathymetry')?.options?.url || '',
    };
    return out;
  });
  add('Equirectangular & Equal-area projections switch with matching raster variants', customProj.equirectangular.state === 'equirectangular' && customProj.equirectangular.mapType === 'atlas:equirectangular' && customProj.equirectangular.hasSuffix && customProj['equal-area'].state === 'equal-area' && customProj['equal-area'].mapType === 'atlas:equal-area' && customProj['equal-area'].hasSuffix && customProj.mercator.state === 'mercator' && customProj.mercator.mapType === 'mercator' && /\/bathymetry(?:\.[a-f0-9]{16})?\.webp$/.test(customProj.mercator.raster), JSON.stringify(customProj));

  await page.click('.atlas-style-btn[data-style-id="atlas-coast"]');
  await page.waitForTimeout(300);
  const styled = await page.evaluate(() => ({
    style: window.__atlas.getStyle(),
    theme: document.documentElement.dataset.theme,
    panelOpen: !document.getElementById('atlas-settings-panel').hidden,
  }));
  add('basemap style switch recolours map without reload', styled.style === 'atlas-coast' && styled.theme === 'atlas-coast' && styled.panelOpen, JSON.stringify(styled));

  await page.locator('[data-setting="graticule"]').click();
  await page.waitForTimeout(150);
  const graticuleOff = await page.evaluate(() => ({
    state: window.__atlas.getGraticule(),
    visibility: window.__atlas.map.getLayer('atlas-line-graticule-0') ? window.__atlas.map.getLayoutProperty('atlas-line-graticule-0', 'visibility') : null,
    checked: document.querySelector('[data-setting="graticule"]').checked,
  }));
  await page.locator('[data-setting="graticule"]').click();
  await page.waitForTimeout(150);
  const graticuleOn = await page.evaluate(() => ({
    state: window.__atlas.getGraticule(),
    visibility: window.__atlas.map.getLayer('atlas-line-graticule-0') ? window.__atlas.map.getLayoutProperty('atlas-line-graticule-0', 'visibility') : null,
    checked: document.querySelector('[data-setting="graticule"]').checked,
  }));
  add('graticule toggle hides and restores graticule lines', graticuleOff.state === false && graticuleOff.visibility === 'none' && graticuleOff.checked === false && graticuleOn.state === true && graticuleOn.visibility === 'visible' && graticuleOn.checked === true, JSON.stringify({ graticuleOff, graticuleOn }));

  const compassProof = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const map = window.__atlas.map;
    map.setBearing(32);
    await sleep(450);
    const el = document.querySelector('[data-control="compass"]');
    const rotor = el.querySelector('.atlas-compass-rotor');
    const at32 = { bearing: map.getBearing(), dataBearing: el.dataset.bearing, transform: rotor?.style.transform || '' };
    el.click();
    await sleep(800);
    const at0 = { bearing: map.getBearing(), dataBearing: el.dataset.bearing };
    return { at32, at0 };
  });
  add('north arrow tracks bearing and resets north', Math.abs(compassProof.at32.bearing - 32) < 2 && /-3[0-9]/.test(compassProof.at32.transform) && compassProof.at32.dataBearing === '32' && Math.abs(compassProof.at0.bearing) < 0.6, JSON.stringify(compassProof));

  await page.locator('[data-setting="compass"]').click();
  await page.waitForTimeout(150);
  const compassHidden = await page.evaluate(() => document.querySelector('[data-control="compass"]').hidden);
  await page.locator('[data-setting="compass"]').click();
  await page.waitForTimeout(150);
  const compassShown = await page.evaluate(() => !document.querySelector('[data-control="compass"]').hidden);
  add('north arrow toggle hides and restores compass', compassHidden === true && compassShown === true, JSON.stringify({ compassHidden, compassShown }));

  await page.locator('[data-setting="scale"]').click();
  await page.waitForTimeout(150);
  const scaleHidden = await page.evaluate(() => document.querySelector('.atlas-scale').hidden);
  await page.locator('[data-setting="scale"]').click();
  await page.waitForTimeout(150);
  const scaleShown = await page.evaluate(() => ({ hidden: document.querySelector('.atlas-scale').hidden, label: document.querySelector('.atlas-scale-label')?.textContent || '' }));
  add('scale bar toggle hides and restores live scale', scaleHidden === true && scaleShown.hidden === false && scaleShown.label.trim().length > 0, JSON.stringify({ scaleHidden, scaleShown }));

  await page.locator('[data-setting="coords"]').click();
  await page.waitForTimeout(150);
  await page.mouse.move(600, 450);
  await page.waitForTimeout(200);
  const coordReadout = await page.evaluate(() => ({
    hidden: document.querySelector('.atlas-coord').hidden,
    text: document.querySelector('.atlas-coord')?.textContent || '',
  }));
  add('coordinate readout follows pointer when enabled', coordReadout.hidden === false && /°[EW]\s*·\s*-?\d+(\.\d+)?°[NS]/.test(coordReadout.text), JSON.stringify(coordReadout));

  await page.click('[data-control="reset-settings"]');
  await page.waitForTimeout(450);
  const resetProof = await page.evaluate(() => ({
    ...window.__atlas.getSettings(),
    theme: document.documentElement.dataset.theme,
    url: window.location.search,
  }));
  add('restore defaults resets projection, basemap and elements', resetProof.style === 'ocean-dark' && resetProof.projection === 'mercator' && resetProof.graticule === true && resetProof.northArrow === true && resetProof.scaleBar === true && resetProof.coordinates === false && resetProof.theme === 'ocean-dark' && !/(style|projection|graticule|compass|scale|coords)=/.test(resetProof.url), JSON.stringify(resetProof));

  await page.click('[data-control="settings-close"]');
  await page.waitForTimeout(200);
  const panelClosed = await page.evaluate(() => document.getElementById('atlas-settings-panel').hidden && document.querySelector('[data-control="settings"]').getAttribute('aria-expanded') === 'false');
  add('settings close button hides panel', panelClosed === true);

  const sourceBefore = await page.evaluate(() => ({
    collapsed: document.getElementById('atlas-source-card').dataset.collapsed,
    detailHidden: document.getElementById('atlas-source-detail').hidden,
    label: document.getElementById('atlas-source-toggle-label')?.textContent || '',
  }));
  await page.click('#atlas-source-toggle');
  await page.waitForTimeout(180);
  const sourceToggled = await page.evaluate(() => ({
    collapsed: document.getElementById('atlas-source-card').dataset.collapsed,
    detailHidden: document.getElementById('atlas-source-detail').hidden,
    label: document.getElementById('atlas-source-toggle-label')?.textContent || '',
    disclaimerVisible: Boolean(document.getElementById('atlas-disclaimer')?.textContent),
  }));
  await page.click('#atlas-source-toggle');
  await page.waitForTimeout(180);
  const sourceRestored = await page.evaluate(() => ({
    collapsed: document.getElementById('atlas-source-card').dataset.collapsed,
    detailHidden: document.getElementById('atlas-source-detail').hidden,
    label: document.getElementById('atlas-source-toggle-label')?.textContent || '',
  }));
  const toggledCollapsed = sourceToggled.collapsed === 'true';
  add(
    'sources & notes panel collapses to compact bar and expands',
    sourceToggled.collapsed !== sourceBefore.collapsed &&
      sourceToggled.detailHidden === toggledCollapsed &&
      sourceToggled.disclaimerVisible === true &&
      sourceToggled.label === (toggledCollapsed ? '来源与说明' : '收起来源与说明') &&
      sourceRestored.collapsed === sourceBefore.collapsed &&
      sourceRestored.detailHidden === (sourceBefore.collapsed === 'true') &&
      sourceRestored.label === sourceBefore.label,
    JSON.stringify({ sourceBefore, sourceToggled, sourceRestored })
  );

  const tabsProof = await page.evaluate(async () => {
    document.querySelector('.atlas-panel-tab[data-panel-tab="legend"]').click();
    await new Promise((r) => setTimeout(r, 150));
    const legend = {
      active: document.getElementById('atlas-legend').dataset.activeTab,
      items: document.querySelectorAll('.atlas-legend-list li').length,
      layersHidden: document.getElementById('atlas-layer-list').hidden,
    };
    document.querySelector('.atlas-panel-tab[data-panel-tab="layers"]').click();
    await new Promise((r) => setTimeout(r, 150));
    return { legend, layers: { active: document.getElementById('atlas-legend').dataset.activeTab, rows: document.querySelectorAll('.atlas-layer-row').length } };
  });
  add('left panel switches between compact layers list and legend swatches', tabsProof.legend.active === 'legend' && tabsProof.legend.items === initial.expectedLegend && tabsProof.legend.layersHidden === true && tabsProof.layers.active === 'layers' && tabsProof.layers.rows === initial.expectedRows, JSON.stringify(tabsProof));

  const orderBefore = await page.evaluate(() => window.__atlas.getLayerOrder());
  await page.focus('.atlas-layer-row[data-layer-id="carbon-flows"] .atlas-layer-drag');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(250);
  const orderAfter = await page.evaluate(() => ({
    order: window.__atlas.getLayerOrder(),
    mapOrder: window.__atlas.map.getStyle().layers.map((layer) => layer.id).filter((id) => id.startsWith('atlas-line-carbon-flows')),
  }));
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(250);
  const orderRestored = await page.evaluate(() => window.__atlas.getLayerOrder());
  const movedIndex = orderAfter.order.indexOf('carbon-flows');
  const prevIndex = orderBefore.indexOf('carbon-flows');
  add('layer list supports keyboard reordering and restacks MapLibre layers', movedIndex === prevIndex - 1 && orderRestored.join('|') === orderBefore.join('|') && orderAfter.mapOrder.length === 4, JSON.stringify({ before: prevIndex, after: movedIndex, restored: orderRestored.join(',') }));

  // Wait for the map to finish rendering symbols before hover hit-testing.
  await page.evaluate(() => new Promise((resolve) => {
    const map = window.__atlas.map;
    if (map.loaded()) return resolve();
    const timer = setTimeout(resolve, 4000);
    map.once('idle', () => { clearTimeout(timer); resolve(); });
  }));
  await page.waitForTimeout(400);

  // Hover a geothermal project symbol to confirm tooltip content.
  const tooltip = await page.evaluate(async () => {
    const doc = window.__atlas.doc;
    const geo = doc.layers.find((l) => l.id === 'geothermal');
    const feature = geo?.data?.features?.[0];
    if (!feature) return { ok: false, reason: 'no geothermal feature' };
    const [lng, lat] = feature.geometry.coordinates;
    const p = window.__atlas.map.project([lng, lat]);
    return { ok: true, x: p.x, y: p.y, name: feature.properties.name, coords: [lng, lat] };
  });
  if (tooltip.ok) {
    await page.mouse.move(tooltip.x, tooltip.y);
    await page.waitForTimeout(350);
    const tip = await page.evaluate(() => {
      const el = document.querySelector('.atlas-tooltip');
      return el && !el.hidden ? el.textContent.trim() : '';
    });
    add('hovering a geothermal symbol shows tooltip', /装机容量|MW|地热|Project|Capacity/i.test(tip), tip.slice(0, 120));
  } else {
    add('hovering a geothermal symbol shows tooltip', false, tooltip.reason || 'no tooltip');
  }

  // Language interactions.
  await page.locator('.atlas-lang-btn[data-locale="en"]').click();
  await page.waitForTimeout(250);
  const en = await page.evaluate(() => ({ locale: window.__atlas.getLocale(), title: document.getElementById('atlas-title')?.textContent }));
  add('bilingual switch changes title', en.locale === 'en' && /Global Offshore & Onshore Oil, Gas & Energy Map/.test(en.title || ''), JSON.stringify(en));
  await page.locator('.atlas-lang-btn[data-locale="zh"]').click();
  await page.waitForTimeout(250);

  add('no page / console errors', errors.length === 0, errors.join('; '));
  add('no external requests', external.length === 0, external.join('; '));
  add('no failed requests', failed.length === 0, failed.join('; '));
  await page.close();

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const mErrors = [];
  mobile.on('pageerror', (error) => mErrors.push(String(error)));
  mobile.on('console', (message) => { if (message.type() === 'error') mErrors.push('console: ' + message.text()); });
  await mobile.goto(`${server.url}${pagePath}`, { waitUntil: 'load', timeout: 60000 });
  await mobile.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await mobile.waitForTimeout(500);
  const mom = await mobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    toggles: document.querySelectorAll('input[data-layer-toggle]').length,
    legendHeight: document.querySelector('.atlas-legend')?.clientHeight || 0,
  }));
  add('mobile has no horizontal overflow and matches desktop toggles', mom.overflowX <= 1 && mom.toggles === initial.toggles.length, JSON.stringify(mom));
  const mobileSettings = await mobile.evaluate(async () => {
    const btn = document.querySelector('[data-control="settings"]');
    const btnRect = btn.getBoundingClientRect();
    btn.click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const panel = document.getElementById('atlas-settings-panel');
    const rect = panel.getBoundingClientRect();
    const info = {
      buttonInViewport: btnRect.left >= 0 && btnRect.right <= window.innerWidth + 1 && btnRect.top >= 0 && btnRect.bottom <= window.innerHeight + 1,
      opened: !panel.hidden,
      panelInViewport: rect.left >= 0 && rect.right <= window.innerWidth + 1 && rect.top >= 0 && rect.bottom <= window.innerHeight + 1,
      projectionButtons: panel.querySelectorAll('[data-projection]').length,
      styleButtons: panel.querySelectorAll('.atlas-style-btn').length,
      switches: panel.querySelectorAll('.atlas-switch').length,
    };
    panel.querySelector('[data-control="settings-close"]').click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    info.closed = document.getElementById('atlas-settings-panel').hidden;
    return info;
  });
  add('mobile settings panel opens within viewport with projection, basemap & switches', mobileSettings.buttonInViewport && mobileSettings.opened && mobileSettings.panelInViewport && mobileSettings.projectionButtons === initial.projections && mobileSettings.styleButtons === initial.styles && mobileSettings.switches === 6 && mobileSettings.closed, JSON.stringify(mobileSettings));
  add('mobile has no page errors', mErrors.length === 0, mErrors.join('; '));
  await mobile.close();
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}

const failedChecks = checks.filter((c) => !c.pass);
console.log(`Global oil & gas checks: ${checks.length - failedChecks.length}/${checks.length} passed`);
if (failedChecks.length) process.exit(1);
