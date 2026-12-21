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
    layers: window.__atlas.doc.layers.map((l) => [l.id, l.recipe, l.toggleable]),
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    legendBox: (() => { const r = document.querySelector('.atlas-legend').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; })(),
  }));
  add('title & subtitle match global energy map', /全球油气与能源转型图/.test(initial.title) && /TZ 浅水区域/.test(initial.subtitle), initial.title);
  add('five custom overlay toggles present', initial.toggles.length === 5 && ['basins', 'tz-shallow', 'oil-blocks', 'geothermal', 'ccs'].every((id) => initial.toggles.includes(id)), initial.toggles.join(', '));
  add('legend renders 11 items and fits', initial.legendItems === 11 && initial.overflowX <= 1, `${initial.legendItems} items · legend ${initial.legendBox.top}-${initial.legendBox.bottom}`);
  add('six style buttons exposed', initial.styleButtons === 6);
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
      const probes = layerId === 'basins' ? ['atlas-fill-basins-0', 'atlas-outline-basins-0']
        : layerId === 'tz-shallow' ? ['atlas-fill-tz-shallow-0', 'atlas-outline-tz-shallow-0']
        : layerId === 'oil-blocks' ? ['atlas-fill-oil-blocks-0', 'atlas-outline-oil-blocks-0']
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

  // Language + style interactions.
  await page.locator('.atlas-lang-btn[data-locale="en"]').click();
  await page.waitForTimeout(250);
  const en = await page.evaluate(() => ({ locale: window.__atlas.getLocale(), title: document.getElementById('atlas-title')?.textContent }));
  add('bilingual switch changes title', en.locale === 'en' && /Global Oil/.test(en.title || ''), JSON.stringify(en));
  await page.locator('.atlas-lang-btn[data-locale="zh"]').click();
  await page.locator('.atlas-style-btn[data-style-id="atlas-coast"]').click();
  await page.waitForTimeout(300);
  const styled = await page.evaluate(() => ({ style: window.__atlas.getStyle(), theme: document.documentElement.dataset.theme }));
  add('style switch recolours map without reload', styled.style === 'atlas-coast' && styled.theme === 'atlas-coast', JSON.stringify(styled));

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
  add('mobile has no page errors', mErrors.length === 0, mErrors.join('; '));
  await mobile.close();
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}

const failedChecks = checks.filter((c) => !c.pass);
console.log(`Global oil & gas checks: ${checks.length - failedChecks.length}/${checks.length} passed`);
if (failedChecks.length) process.exit(1);
