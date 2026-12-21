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

const server = await startStaticServer(ROOT);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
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

  const res = await page.goto(`${server.url}/global-oil-gas/index.html`, { waitUntil: 'load', timeout: 60000 });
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
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    legendBox: (() => { const r = document.querySelector('.atlas-legend').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; })(),
  }));
  add('title & subtitle match global energy map', /全球油气与能源转型图/.test(initial.title) && /TZ 浅水区域/.test(initial.subtitle), initial.title);
  add('basemap + four custom overlay toggles present', initial.toggles.length === 5 && ['bathymetry', 'oil-gas', 'tz-shallow', 'geothermal', 'ccs'].every((id) => initial.toggles.includes(id)), initial.toggles.join(', '));
  add('legend renders 11 items and fits', initial.legendItems === 11 && initial.overflowX <= 1, `${initial.legendItems} items · legend ${initial.legendBox.top}-${initial.legendBox.bottom}`);
  add('six basemap style buttons exposed in settings', initial.styleButtons === 6);
  add('map toolbar exposes settings, compass, zoom, fullscreen and reset', ['settings', 'compass', 'zoom-in', 'zoom-out', 'fullscreen', 'reset'].every((id) => initial.toolbarControls.includes(id)) && initial.compassHidden === false && initial.scaleLabel.trim().length > 0, `${initial.toolbarControls.join(', ')} · scale ${initial.scaleLabel}`);
  add('raster + polygons + symbols stack built', initial.layers.some((l) => l[1] === 'raster') && initial.layers.some((l) => l[1] === 'polygons') && initial.layers.some((l) => l[1] === 'symbols'), JSON.stringify(initial.layers.map((l) => l[0])));

  // Toggle each layer off and verify MapLibre layer visibility + state, then restore.
  const toggleProof = {};
  for (const id of initial.toggles) {
    toggleProof[id] = await page.evaluate(async (layerId) => {
      const input = document.querySelector(`input[data-layer-toggle="${layerId}"]`);
      const before = window.__atlas.getLayerVisibility()[layerId];
      input.click();
      await new Promise((r) => setTimeout(r, 120));
      const after = window.__atlas.getLayerVisibility()[layerId];
      const map = window.__atlas.map;
      const probes = layerId === 'bathymetry' ? ['atlas-raster-bathymetry']
        : layerId === 'tz-shallow' ? ['atlas-raster-tz-shallow']
        : layerId === 'oil-gas' ? ['atlas-symbol-oil-gas-0', 'atlas-symbol-oil-gas-1']
        : layerId === 'geothermal' ? ['atlas-symbol-geothermal-0', 'atlas-symbol-geothermal-1']
        : ['atlas-symbol-ccs-0', 'atlas-symbol-ccs-1'];
      const hidden = probes.map((layer) => (map.getLayer(layer) ? map.getLayoutProperty(layer, 'visibility') : 'missing'));
      input.click();
      await new Promise((r) => setTimeout(r, 120));
      const restored = window.__atlas.getLayerVisibility()[layerId];
      return { before, after, hidden, restored, probes };
    }, id);
    const ok = toggleProof[id].before === true && toggleProof[id].after === false &&
      toggleProof[id].hidden.every((v) => v === 'none') && toggleProof[id].restored === true;
    add(`toggle ${id} hides and restores map layer`, ok, JSON.stringify(toggleProof[id]));
  }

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
      scrollFits: panel.scrollHeight <= panel.clientHeight + 1,
    };
  });
  add('settings button opens map settings panel', panelState.opened && panelState.projectionButtons === 2 && panelState.styleButtons === 6 && panelState.switches === 4 && panelState.withinViewport && panelState.clearsGear, JSON.stringify(panelState));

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
  add('bilingual switch changes title', en.locale === 'en' && /Global Oil/.test(en.title || ''), JSON.stringify(en));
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
  await mobile.goto(`${server.url}/global-oil-gas/index.html`, { waitUntil: 'load', timeout: 60000 });
  await mobile.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await mobile.waitForTimeout(500);
  const mom = await mobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    toggles: document.querySelectorAll('input[data-layer-toggle]').length,
    legendHeight: document.querySelector('.atlas-legend')?.clientHeight || 0,
  }));
  add('mobile has no horizontal overflow & 5 toggles', mom.overflowX <= 1 && mom.toggles === 5, JSON.stringify(mom));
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
  add('mobile settings panel opens within viewport with projection, basemap & switches', mobileSettings.buttonInViewport && mobileSettings.opened && mobileSettings.panelInViewport && mobileSettings.projectionButtons === 2 && mobileSettings.styleButtons === 6 && mobileSettings.switches === 4 && mobileSettings.closed, JSON.stringify(mobileSettings));
  add('mobile has no page errors', mErrors.length === 0, mErrors.join('; '));
  await mobile.close();
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}

const failedChecks = checks.filter((c) => !c.pass);
console.log(`Global oil & gas checks: ${checks.length - failedChecks.length}/${checks.length} passed`);
if (failedChecks.length) process.exit(1);
