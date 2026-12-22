import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '../atlas-engine/node_modules/playwright-core/index.mjs';
import { startStaticServer } from '../atlas-engine/src/engine/serve.mjs';

const server = await startStaticServer(path.resolve(process.argv[2]));
let browser;
try {
  browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome',
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(server.url).origin) errors.push(req.url());
  });
  let cards = 0;
  await page.route('**/cards-*.json', async route => {
    if (++cards === 1) return route.fulfill({ status: 503, body: '' });
    await new Promise(resolve => setTimeout(resolve, 200));
    await route.continue();
  });
  let intensity = 0, flows = 0, nightLights = 0, weather = 0;
  page.on('request', req => {
    if (/ocean-(wind|currents)\.[a-f0-9]+\.json/.test(req.url())) weather++;
  });
  await page.route('**/carbon-intensity.*.json', async route => {
    intensity++;
    await new Promise(resolve => setTimeout(resolve, 200));
    await route.continue();
  });
  await page.route('**/carbon-flows.*.json', route =>
    ++flows === 1 ? route.fulfill({ status: 503, body: '' }) : route.continue());
  await page.route('**/night-lights.*.webp', route => {
    nightLights++;
    return nightLights === 1 ? route.fulfill({ status: 503, body: '' }) : route.continue();
  });
  await page.goto(server.url + '/index.html');
  await page.waitForFunction(() => window.__atlas?.ready);
  assert.equal(intensity + flows + cards + nightLights + weather, 0);
  if (await page.evaluate(() => !!window.__atlas.doc.cityCard)) {
    const names = await page.evaluate(() => window.__atlas.doc.cityCard.entries.slice(0, 2).map(e => e.name));
    await page.evaluate(name => window.__atlas.openCityCard(name), names[0]);
    await page.locator('.atlas-city-retry').click();
    await page.evaluate(() => window.__atlas.closeCityCard());
    await page.waitForFunction(() => !window.__atlas.doc.cityCard.detailsUrl);
    assert.equal(await page.evaluate(() => window.__atlas.getOpenCityCard()), null);
    await page.evaluate(name => window.__atlas.openCityCard(name), names[1]);
    await page.waitForSelector('.atlas-city-stat');
    assert.equal(await page.evaluate(() => window.__atlas.getOpenCityCard()), names[1]);
    assert.equal(cards, 2);
    assert.deepEqual(errors, []);
    console.log('PASS deferred cards, retry, close during load and reuse');
  } else {
    const result = await page.evaluate(async () => {
      const api = window.__atlas;
      const id = 'carbon-intensity';
      const layer = api.doc.layers.find(l => l.id === id);
      for (const visible of [true, false, true, false]) api.setLayerVisibility(id, visible);
      await api.whenLayersReady();
      const hidden = !api.getLayerVisibility()[id];
      api.setLayerVisibility(id, true);
      return [hidden, layer.data.features.length, layer.data.features.every(f => !!f.geometry)];
    });
    assert.deepEqual(result, [true, 241, true]);
    assert.equal(intensity, 1);
    const toggle = () => page.evaluate(() => window.__atlas.setLayerVisibility('carbon-flows', true));
    await toggle();
    await page.waitForFunction(() => !window.__atlas.getLayerVisibility()['carbon-flows']);
    await toggle();
    await page.evaluate(() => window.__atlas.whenLayersReady());
    assert.equal(flows, 2);
    assert.equal(await page.evaluate(() => window.__atlas.doc.layers.find(l => l.id === 'carbon-flows').data.features.length > 0), true);
    const night = await page.evaluate(async () => {
      const api = window.__atlas;
      const id = 'night-lights';
      const layer = api.doc.layers.find(l => l.id === id);
      if (!layer?.deferred) return { skipped: true };
      const before = api.getLayerVisibility()[id];
      api.setLayerVisibility(id, true);
      await api.whenLayersReady();
      const failed = { visible: api.getLayerVisibility()[id], warning: document.querySelector('.atlas-layer-row[data-layer-id="night-lights"] [role="alert"]')?.textContent || '' };
      api.setLayerVisibility(id, true);
      await api.whenLayersReady();
      const shown = api.getLayerVisibility()[id];
      const visibility = api.map.getLayer('atlas-raster-night-lights')
        ? api.map.getLayoutProperty('atlas-raster-night-lights', 'visibility') : 'missing';
      const warningCleared = !document.querySelector('.atlas-layer-row[data-layer-id="night-lights"] [role="alert"]');
      api.setLayerVisibility(id, false);
      await api.whenLayersReady();
      api.setLayerVisibility(id, true);
      await api.whenLayersReady();
      api.setLayerVisibility(id, false);
      return { skipped: false, before, failed, shown, visibility, warningCleared };
    });
    assert.equal(night.skipped, false, 'night-lights should be deferred');
    assert.equal(night.before, false);
    assert.equal(night.failed.visible, false);
    assert.match(night.failed.warning, /加载失败|Load failed/);
    assert.equal(night.shown, true);
    assert.equal(night.visibility, 'visible');
    assert.equal(night.warningCleared, true);
    assert.equal(nightLights, 2, 'failed raster retries once and is then reused');
    assert.deepEqual(errors, []);
    console.log('PASS deferred layers, concurrent toggles, retry, deferred raster and local requests');
  }
} finally {
  await browser?.close();
  await server.close();
}
