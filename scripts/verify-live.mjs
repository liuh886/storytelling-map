import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from '../atlas-engine/node_modules/playwright-core/index.mjs';
import { startStaticServer } from '../atlas-engine/src/engine/serve.mjs';
import specs from '../atlas-engine/release-specs.json' with { type: 'json' };

const args = process.argv.slice(2);
let target = null;
let assetBaseArg = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--asset-base-url') assetBaseArg = args[++i];
  else if (!target) target = args[i];
  else throw new Error(`Unknown argument: ${args[i]}`);
}
if (!target) throw new Error('Pass a packaged atlas directory or its HTTPS base URL [--asset-base-url <url>]');
const remote = /^https:\/\//.test(target);
const server = remote ? null : await startStaticServer(path.resolve(target));
const base = new URL((server?.url || target).replace(/\/*$/, '/'));
const assetBase = assetBaseArg ? new URL(assetBaseArg.replace(/\/*$/, '/')) : null;
const local = url => url.origin === base.origin && url.pathname.startsWith(base.pathname);
const allowedRequest = url => local(url) || Boolean(assetBase && url.origin === assetBase.origin && url.pathname.startsWith(assetBase.pathname));
async function read(name) {
  const url = new URL(name, base);
  assert.ok(local(url), 'Outside package: ' + name);
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert.ok(res.ok, name + ' HTTP ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

let browser;
try {
  const release = JSON.parse(await read('release.json'));
  assert.equal(release.releaseVersion, 1);
  assert.ok(release.engine?.name && release.engine?.version, 'Release must declare engine metadata');
  const { maps, files } = release;
  assert.deepEqual(maps.map(map => map.id), specs.map(key => path.basename(key)));
  for (const [file, expected] of Object.entries(files)) {
    assert.equal(createHash('sha256').update(await read(file)).digest('hex'), expected, file);
  }
  assert.ok(files['attribution.txt'], 'Release must include source credits');
  console.log('PASS content hashes', Object.keys(files).length);
  browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome',
    args: ['--use-gl=angle','--enable-webgl','--ignore-gpu-blocklist', ...(remote ? ['--disable-http2'] : [])] });
  for (const map of maps) {
    const url = new URL(map.path, base);
    assert.ok(local(url) && files[map.path]);
    const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('response', res => { if (res.status() >= 400) failures.push(res.url()); });
    page.on('requestfailed', req => {
      if (!req.failure()?.errorText.includes('ERR_ABORTED')) failures.push(req.url());
    });
    await page.route('**/*', route => {
      const request = new URL(route.request().url());
      if (allowedRequest(request) || ['blob:', 'data:'].includes(request.protocol)) return route.continue();
      failures.push(request.href);
      return route.abort();
    });
    async function visit(link) {
      await page.goto(link, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__atlas?.ready || document.documentElement.dataset.ready === 'error');
      assert.equal(await page.evaluate(() => window.__atlas?.ready), true, map.id);
    }
    await visit(url.href);
    const snapshot = await page.evaluate(async () => {
      const api = window.__atlas;
      const lazy = api.doc.layers.filter(layer => layer.dataUrl || layer.deferred);
      for (const layer of lazy) api.setLayerVisibility(layer.id, true);
      await api.whenLayersReady();
      for (const layer of lazy) {
        if (layer.dataUrl && layer.data.features.length !== layer.featureCount) throw new Error(layer.id);
        if (!api.getLayerVisibility()[layer.id]) throw new Error('Layer did not activate: ' + layer.id);
      }
      const missingTooltip = [];
      const missingSearch = [];
      for (const layer of api.doc.layers) {
        if (!Array.isArray(layer.data?.features) || !layer.data.features.length) continue;
        const keys = new Set();
        for (const feature of layer.data.features) {
          for (const key of Object.keys(feature.properties || {})) keys.add(key);
        }
        const tooltipFields = new Set();
        for (const item of layer.tooltip || []) {
          const field = typeof item === 'string' ? item : item.field;
          if (typeof field === 'string') tooltipFields.add(field);
          else if (field && typeof field === 'object') Object.values(field).forEach(value => tooltipFields.add(value));
        }
        for (const field of tooltipFields) {
          if (!keys.has(field) && !keys.has(field + '_en') && !keys.has(field + '_zh')) missingTooltip.push(layer.id + ':' + field);
        }
        if (layer.search && typeof layer.search === 'object') {
          const searchFields = new Set();
          if (typeof layer.search.titleField === 'string') searchFields.add(layer.search.titleField);
          if (typeof layer.search.idField === 'string') searchFields.add(layer.search.idField);
          for (const item of layer.search.fields || []) {
            const field = typeof item === 'string' ? item : item?.field;
            if (typeof field === 'string') searchFields.add(field);
          }
          for (const item of layer.search.subtitleFields || []) {
            const field = typeof item === 'string' ? item : item?.field;
            if (typeof field === 'string') searchFields.add(field);
          }
          for (const field of searchFields) {
            if (!keys.has(field) && !keys.has(field + '_en') && !keys.has(field + '_zh')) missingSearch.push(layer.id + ':' + field);
          }
        }
      }
      const card = api.doc.infoCard || api.doc.cityCard;
      if (card) api.openInfoCard(String(card.entries[0][card.matchField]));
      return { id: api.doc.spec.id, card: !!card, missingTooltip, missingSearch, lazyCount: lazy.length };
    });
    assert.equal(snapshot.id, map.id);
    assert.ok(snapshot.lazyCount >= 0);
    assert.deepEqual(snapshot.missingTooltip, [], map.id + ' compact pruning removed tooltip fields');
    assert.deepEqual(snapshot.missingSearch, [], map.id + ' compact pruning removed search fields');
    if (snapshot.card) {
      await page.waitForFunction(() => {
        const api = window.__atlas;
        return api.getState().activeCard != null && !(api.doc.infoCard || api.doc.cityCard).detailsUrl;
      });
      const cardState = await page.evaluate(() => {
        const api = window.__atlas;
        const card = api.doc.infoCard || api.doc.cityCard;
        const expectedBar = card.layout?.bar?.parts?.length || 0;
        const result = {
          expectedBar,
          bar: document.querySelectorAll('#atlas-city-card .atlas-city-sector-seg').length,
          stats: document.querySelectorAll('#atlas-city-card .atlas-city-stat').length,
          active: api.getOpenInfoCard(),
        };
        api.closeInfoCard();
        return result;
      });
      assert.ok(cardState.stats > 0, map.id + ' info card rendered no stats');
      if (cardState.expectedBar) assert.equal(cardState.bar, cardState.expectedBar, map.id + ' sector bar');
      assert.equal(await page.evaluate(() => window.__atlas.getOpenInfoCard()), null);
      await page.waitForTimeout(250);
      const clicked = await page.evaluate(() => {
        const api = window.__atlas;
        const card = api.doc.infoCard || api.doc.cityCard;
        const matchField = card.matchField || 'name';
        const map = api.map;
        const entries = card.entries.filter(entry => !entry.aggregate &&
          Number.isFinite(Number(entry.lon)) && Number.isFinite(Number(entry.lat)));
        for (const entry of entries) {
          const point = map.project([Number(entry.lon), Number(entry.lat)]);
          if (point.x < 0 || point.y < 0 || point.x > window.innerWidth || point.y > window.innerHeight) continue;
          const lngLat = map.unproject(point);
          map.fire('click', { point, lngLat });
          const active = api.getOpenInfoCard();
          if (active === entry[matchField]) {
            const panel = document.getElementById('atlas-city-card');
            const opened = {
              ok: true,
              active,
              expected: entry[matchField],
              open: Boolean(panel && !panel.hidden),
              stats: document.querySelectorAll('#atlas-city-card .atlas-city-stat').length,
            };
            api.closeInfoCard();
            return opened;
          }
          api.closeInfoCard();
        }
        return { ok: false, active: api.getOpenInfoCard(), expectedCount: entries.length };
      });
      assert.equal(clicked.ok, true, map.id + ' compact city click failed: ' + JSON.stringify(clicked));
      assert.equal(clicked.open, true);
      assert.ok(clicked.stats > 0);
    }
    if (map.id === 'global-oil-gas') {
      const share = await page.evaluate(() => {
        const api = window.__atlas;
        api.setLocale('en');
        api.setNorthArrow(false);
        const order = api.getLayerOrder();
        order.unshift(order.pop());
        api.setLayerOrder(order);
        return { url: api.getShareUrl(), order, visibility: api.getLayerVisibility() };
      });
      assert.ok(!new URL(page.url()).searchParams.has('layers'));
      assert.ok(local(new URL(share.url)));
      await visit(share.url);
      const state = await page.evaluate(() => window.__atlas.getState());
      assert.deepEqual(state.layerOrder, share.order);
      assert.deepEqual(state.visibility, share.visibility);
      assert.equal(state.locale, 'en');
      assert.equal(state.northArrow, false);
    }
    assert.deepEqual(failures, []);
    console.log('PASS', map.id);
    await page.close();
  }
} finally {
  await browser?.close();
  await server?.close();
}
