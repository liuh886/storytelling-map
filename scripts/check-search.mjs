#!/usr/bin/env node
/*
 * Browser E2E verification for the Map Atlas Search component (Feature A).
 * Covers global-oil-gas (card + tooltip modes, deep links, bilingual labels,
 * mobile layout) and coastal-china-overview (cityCard reuse + river tooltip).
 */
import fs from 'node:fs';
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

function resolveMapTarget(envName, builtRel, stagedRel) {
  const override = process.env[envName];
  if (override) {
    const abs = path.resolve(override);
    return { dir: abs, pagePath: '/index.html', label: abs };
  }
  const built = path.join(ROOT, builtRel);
  if (fs.existsSync(path.join(built, 'index.html'))) {
    return { dir: built, pagePath: '/index.html', label: builtRel };
  }
  const staged = path.join(ROOT, stagedRel);
  return { dir: staged, pagePath: '/index.html', label: stagedRel };
}

function attachMonitors(page) {
  const errors = [];
  const external = [];
  const failed = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => failed.push(request.url()));
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.hostname !== '127.0.0.1' && !request.url().startsWith('data:')) external.push(request.url());
    } catch {
      /* ignore non-URL schemes */
    }
  });
  return { errors, external, failed };
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await page.waitForTimeout(500);
}

async function waitMapSettled(page, timeout = 5000) {
  await page.evaluate((ms) => new Promise((resolve) => {
    const map = window.__atlas?.map;
    if (!map) return resolve();
    const timer = setTimeout(resolve, ms);
    map.once('idle', () => { clearTimeout(timer); resolve(); });
  }), timeout);
  await page.waitForTimeout(250);
}

async function readHighlightCount(page) {
  return page.evaluate(async () => {
    const src = window.__atlas?.map?.getSource('atlas-src-search-highlight');
    if (!src) return -1;
    if (typeof src.getData === 'function') {
      const data = await src.getData();
      return Array.isArray(data?.features) ? data.features.length : 0;
    }
    const raw = src._data;
    return Array.isArray(raw?.features) ? raw.features.length : 0;
  });
}

async function isVisible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
  }, selector);
}

async function runSearch(page, query) {
  const input = page.locator('#atlas-search-panel .atlas-search-input');
  await input.fill(query);
  await page.waitForTimeout(260);
  return page.evaluate(() => {
    const items = [...document.querySelectorAll('#atlas-search-panel .atlas-search-item')];
    return items.map((el, index) => ({
      index,
      layer: el.dataset.layerId || el.dataset.layer || el.getAttribute('data-layer-id') || '',
      text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140),
    }));
  });
}

async function clickSearchItem(page, { layerId, matchText } = {}) {
  const clicked = await page.evaluate(({ layer, text }) => {
    const items = [...document.querySelectorAll('#atlas-search-panel .atlas-search-item')];
    const needle = String(text || '').toLowerCase();
    const byLayer = layer
      ? items.find((el) => (el.dataset.layerId || el.dataset.layer || el.getAttribute('data-layer-id') || '') === layer && (!needle || (el.textContent || '').toLowerCase().includes(needle)))
      : null;
    const byText = needle ? items.find((el) => (el.textContent || '').toLowerCase().includes(needle)) : null;
    const target = byLayer || byText || items[0];
    if (!target) return null;
    target.click();
    return {
      layer: target.dataset.layerId || target.dataset.layer || '',
      text: (target.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
    };
  }, { layer: layerId || '', text: matchText || '' });
  return clicked;
}

const oilGasTarget = resolveMapTarget(
  'ATLAS_OIL_GAS_DIR',
  path.join('atlas-output', 'global-oil-gas', 'web'),
  'global-oil-gas'
);
const coastalTarget = resolveMapTarget(
  'ATLAS_COASTAL_DIR',
  path.join('atlas-output', 'coastal-china-overview', 'web'),
  path.join('coastal-cities', 'atlas', 'plates', 'coastal-china-overview')
);

const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
});

try {
  /* =================================================== Global Oil & Gas */
  console.log(`\n[global-oil-gas] serving ${oilGasTarget.label}`);
  const oilServer = await startStaticServer(oilGasTarget.dir);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const mon = attachMonitors(page);
    const res = await page.goto(`${oilServer.url}${oilGasTarget.pagePath}`, { waitUntil: 'load', timeout: 60000 });
    add('oil-gas: responds 200', res && res.status() === 200);
    await waitReady(page);

    // 1. Trigger button + Ctrl+K shortcut.
    const triggerVisible = await isVisible(page, '[data-control="search"]');
    await page.click('[data-control="search"]');
    await page.waitForTimeout(200);
    const panelOpenedByBtn = await isVisible(page, '#atlas-search-panel');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);
    const panelClosedByEsc = !(await isVisible(page, '#atlas-search-panel'));
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(200);
    const shortcutProof = await page.evaluate(() => {
      const panel = document.getElementById('atlas-search-panel');
      const input = panel?.querySelector('.atlas-search-input');
      return {
        open: Boolean(panel && !panel.hidden),
        focused: Boolean(input && document.activeElement === input),
      };
    });
    add(
      'oil-gas: [data-control="search"] and Ctrl+K open #atlas-search-panel',
      triggerVisible && panelOpenedByBtn && panelClosedByEsc && shortcutProof.open && shortcutProof.focused,
      JSON.stringify({ triggerVisible, panelOpenedByBtn, panelClosedByEsc, shortcutProof })
    );

    // Discover real values dynamically from loaded layers.
    const samples = await page.evaluate(async () => {
      const api = window.__atlas;
      const getProps = async (layerId) => {
        if (typeof api.ensureLayer === 'function') await api.ensureLayer(layerId);
        const data = (typeof api.getLayerData === 'function' ? api.getLayerData(layerId) : null)
          || api.doc.layers.find((l) => l.id === layerId)?.data;
        const features = data?.features || [];
        return features.map((f) => f.properties || {});
      };
      const geo = await getProps('geothermal');
      const ccs = await getProps('ccs');
      const og = await getProps('oil-gas');
      const countries = await getProps('countries');

      const geoWithId = geo.find((p) => p.id && p.name && String(p.name).trim().length >= 4) || geo[0] || {};
      const geoWithOp = geo.find((p) => p.operator && String(p.operator).trim().length >= 3)
        || og.find((p) => p.operator && String(p.operator).trim().length >= 3)
        || {};
      const ccsWithId = ccs.find((p) => p.id && p.name && String(p.name).trim().length >= 4) || ccs[0] || {};
      const statusSample = (geoWithId.status || geoWithId.status_en || ccsWithId.status || '').trim();
      const norway = countries.find((p) => /norway/i.test(String(p.name || '')) || p.name_zh === '挪威') || null;
      return {
        geoId: geoWithId.id || '',
        geoName: geoWithId.name || '',
        operator: geoWithOp.operator || '',
        ccsId: ccsWithId.id || '',
        ccsName: ccsWithId.name || '',
        status: statusSample,
        country: norway?.name || 'Norway',
        countryZh: norway?.name_zh || '挪威',
      };
    });

    // 2. Search across operator, country, status, project name.
    const opHits = samples.operator ? await runSearch(page, samples.operator) : [];
    const countryHits = await runSearch(page, samples.country);
    const statusHits = samples.status ? await runSearch(page, samples.status) : [];
    const nameHits = samples.geoName ? await runSearch(page, samples.geoName) : [];
    add(
      'oil-gas: searching operator, country, status, and project name returns matches',
      opHits.length > 0 && countryHits.length > 0 && statusHits.length > 0 && nameHits.length > 0,
      JSON.stringify({
        operator: [samples.operator, opHits.length],
        country: [samples.country, countryHits.length],
        status: [samples.status, statusHits.length],
        project: [samples.geoName, nameHits.length],
      })
    );

    // 3. Select a geothermal/ccs match -> fly, highlight, #atlas-feature-card, [data-search-copy].
    const cardQuery = samples.ccsName || samples.geoName;
    const cardLayer = samples.ccsName ? 'ccs' : 'geothermal';
    await runSearch(page, cardQuery);
    const cardPicked = await clickSearchItem(page, { layerId: cardLayer, matchText: cardQuery });
    await waitMapSettled(page);
    const cardHighlight = await readHighlightCount(page);
    const cardState = await page.evaluate(() => {
      const card = document.getElementById('atlas-feature-card');
      const copyBtn = card?.querySelector('[data-search-copy]');
      return {
        visible: Boolean(card && !card.hidden && card.getBoundingClientRect().width > 0),
        hasCopy: Boolean(copyBtn && !copyBtn.hidden && copyBtn.getBoundingClientRect().width > 0),
        title: (card?.querySelector('h2')?.textContent || '').trim(),
      };
    });
    add(
      'oil-gas: selecting ccs/geothermal opens #atlas-feature-card with highlight & copy link',
      Boolean(cardPicked) && cardHighlight > 0 && cardState.visible && cardState.hasCopy,
      JSON.stringify({ cardPicked, cardHighlight, cardState })
    );

    // 4. Search country -> tooltip mode opens #atlas-search-pinned.
    await page.click('[data-control="search"]');
    await page.waitForTimeout(180);
    await runSearch(page, samples.countryZh || samples.country);
    const countryPicked = await clickSearchItem(page, { layerId: 'countries', matchText: samples.countryZh || samples.country });
    await waitMapSettled(page);
    const pinnedHighlight = await readHighlightCount(page);
    const pinnedState = await page.evaluate(() => {
      const el = document.getElementById('atlas-search-pinned');
      return {
        visible: Boolean(el && !el.hidden && el.getBoundingClientRect().width > 0),
        text: (el?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100),
      };
    });
    add(
      'oil-gas: selecting country opens #atlas-search-pinned (tooltip mode)',
      Boolean(countryPicked) && pinnedState.visible && pinnedHighlight > 0,
      JSON.stringify({ countryPicked, pinnedHighlight, pinnedState })
    );

    // 5. Pressing Esc clears highlight and hides #atlas-feature-card / #atlas-search-pinned.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(240);
    const afterEscHighlight = await readHighlightCount(page);
    const afterEsc = {
      featureCardHidden: !(await isVisible(page, '#atlas-feature-card')),
      pinnedHidden: !(await isVisible(page, '#atlas-search-pinned')),
      highlight: afterEscHighlight,
    };
    add(
      'oil-gas: Esc clears highlight and hides #atlas-feature-card / #atlas-search-pinned',
      afterEsc.featureCardHidden && afterEsc.pinnedHidden && afterEsc.highlight === 0,
      JSON.stringify(afterEsc)
    );

    // 8. Bilingual switch (en / zh) updates search button & placeholder labels.
    await page.click('[data-control="search"]');
    await page.waitForTimeout(160);
    const zhLabels = await page.evaluate(() => ({
      aria: document.querySelector('[data-control="search"]')?.getAttribute('aria-label') || '',
      title: document.querySelector('[data-control="search"]')?.getAttribute('title') || '',
      placeholder: document.querySelector('#atlas-search-panel .atlas-search-input')?.getAttribute('placeholder') || '',
    }));
    await page.locator('.atlas-lang-btn[data-locale="en"]').click();
    await page.waitForTimeout(220);
    const enLabels = await page.evaluate(() => ({
      aria: document.querySelector('[data-control="search"]')?.getAttribute('aria-label') || '',
      title: document.querySelector('[data-control="search"]')?.getAttribute('title') || '',
      placeholder: document.querySelector('#atlas-search-panel .atlas-search-input')?.getAttribute('placeholder') || '',
    }));
    await page.locator('.atlas-lang-btn[data-locale="zh"]').click();
    await page.waitForTimeout(180);
    const i18nOk = /search/i.test(`${enLabels.aria} ${enLabels.title}`)
      && /search/i.test(enLabels.placeholder)
      && /搜索/.test(`${zhLabels.aria} ${zhLabels.title} ${zhLabels.placeholder}`)
      && zhLabels.placeholder !== enLabels.placeholder;
    add('oil-gas: bilingual switch updates search button and placeholder labels', i18nOk, JSON.stringify({ zhLabels, enLabels }));

    add('oil-gas: no page / console errors', mon.errors.length === 0, mon.errors.join('; '));
    add('oil-gas: no external requests', mon.external.length === 0, mon.external.join('; '));
    add('oil-gas: no failed requests', mon.failed.length === 0, mon.failed.join('; '));
    await page.close();

    // 6. Direct deep-link ?focus=geothermal:<realId>
    const focusPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const focusMon = attachMonitors(focusPage);
    const focusId = samples.geoId || 'L100001026021';
    const focusUrl = `${oilServer.url}${oilGasTarget.pagePath}?focus=${encodeURIComponent(`geothermal:${focusId}`)}`;
    await focusPage.goto(focusUrl, { waitUntil: 'load', timeout: 60000 });
    await waitReady(focusPage);
    await focusPage.waitForFunction(() => {
      const card = document.getElementById('atlas-feature-card');
      return Boolean(card && !card.hidden && card.getBoundingClientRect().width > 0);
    }, null, { timeout: 15000 }).catch(() => {});
    await waitMapSettled(focusPage);
    const focusCardOpen = await isVisible(focusPage, '#atlas-feature-card');
    const focusHighlight = await readHighlightCount(focusPage);
    add(
      `oil-gas: ?focus=geothermal:${focusId} opens #atlas-feature-card with active highlight`,
      focusCardOpen && focusHighlight > 0,
      JSON.stringify({ focusId, focusCardOpen, focusHighlight })
    );
    add('oil-gas (?focus): no page / console / external / failed errors', focusMon.errors.length === 0 && focusMon.external.length === 0 && focusMon.failed.length === 0, JSON.stringify(focusMon));
    await focusPage.close();

    // 7. Direct deep-link ?q=Norway
    const qPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const qMon = attachMonitors(qPage);
    await qPage.goto(`${oilServer.url}${oilGasTarget.pagePath}?q=Norway`, { waitUntil: 'load', timeout: 60000 });
    await waitReady(qPage);
    await qPage.waitForTimeout(350);
    const qState = await qPage.evaluate(() => {
      const panel = document.getElementById('atlas-search-panel');
      const input = panel?.querySelector('.atlas-search-input');
      const items = panel?.querySelectorAll('.atlas-search-item') || [];
      return {
        open: Boolean(panel && !panel.hidden),
        value: input?.value || '',
        matches: items.length,
      };
    });
    add(
      'oil-gas: ?q=Norway opens #atlas-search-panel pre-filled with matches',
      qState.open && qState.value === 'Norway' && qState.matches > 0,
      JSON.stringify(qState)
    );
    add('oil-gas (?q): no page / console / external / failed errors', qMon.errors.length === 0 && qMon.external.length === 0 && qMon.failed.length === 0, JSON.stringify(qMon));
    await qPage.close();

    // 9. Mobile 390x844 layout & overflow check.
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const mMon = attachMonitors(mobile);
    await mobile.goto(`${oilServer.url}${oilGasTarget.pagePath}`, { waitUntil: 'load', timeout: 60000 });
    await waitReady(mobile);
    await mobile.click('[data-control="search"]');
    await mobile.waitForTimeout(220);
    const mState = await mobile.evaluate(() => {
      const panel = document.getElementById('atlas-search-panel');
      const rect = panel?.getBoundingClientRect();
      return {
        open: Boolean(panel && !panel.hidden),
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        inViewport: Boolean(rect && rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.top >= -1 && rect.bottom <= window.innerHeight + 1),
        rect: rect ? { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), bottom: Math.round(rect.bottom) } : null,
      };
    });
    add(
      'oil-gas mobile (390×844): search opens inside viewport with overflowX <= 1',
      mState.open && mState.inViewport && mState.overflowX <= 1,
      JSON.stringify(mState)
    );
    add('oil-gas mobile: no page / console / external / failed errors', mMon.errors.length === 0 && mMon.external.length === 0 && mMon.failed.length === 0, JSON.stringify(mMon));
    await mobile.close();
  } finally {
    await oilServer.close().catch(() => {});
  }

  /* ============================================= Coastal China Overview */
  console.log(`\n[coastal-china-overview] serving ${coastalTarget.label}`);
  const coastalServer = await startStaticServer(coastalTarget.dir);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const mon = attachMonitors(page);
    const res = await page.goto(`${coastalServer.url}${coastalTarget.pagePath}`, { waitUntil: 'load', timeout: 60000 });
    add('coastal: responds 200', res && res.status() === 200);
    await waitReady(page);

    // 1. Searching 宁波 selects city and reuses #atlas-city-card.
    await page.click('[data-control="search"]');
    await page.waitForTimeout(180);
    const ningboHits = await runSearch(page, '宁波');
    const ningboPicked = await clickSearchItem(page, { layerId: 'economy', matchText: '宁波' });
    await waitMapSettled(page);
    const cityCardState = await page.evaluate(() => {
      const card = document.getElementById('atlas-city-card');
      return {
        visible: Boolean(card && !card.hidden && card.getBoundingClientRect().width > 0),
        title: (card?.querySelector('.atlas-city-title')?.textContent || '').trim(),
      };
    });
    add(
      'coastal: searching 宁波 and selecting opens #atlas-city-card',
      ningboHits.length > 0 && Boolean(ningboPicked) && cityCardState.visible && /宁波/.test(cityCardState.title),
      JSON.stringify({ hits: ningboHits.length, ningboPicked, cityCardState })
    );

    // 2. Searching a real river (Yangtze / 长江 / first river) opens #atlas-search-pinned.
    const riverQuery = await page.evaluate(async () => {
      const api = window.__atlas;
      if (typeof api.ensureLayer === 'function') await api.ensureLayer('rivers');
      const data = (typeof api.getLayerData === 'function' ? api.getLayerData('rivers') : null)
        || api.doc.layers.find((l) => l.id === 'rivers')?.data;
      const features = data?.features || [];
      const yangtze = features.find((f) => /yangtze|chang jiang|长江/i.test(`${f.properties?.name || ''} ${f.properties?.name_en || ''}`));
      return yangtze?.properties?.name_en || yangtze?.properties?.name || features[0]?.properties?.name || 'Yangtze';
    });
    await page.click('[data-control="search"]');
    await page.waitForTimeout(180);
    const riverHits = await runSearch(page, riverQuery);
    const riverPicked = await clickSearchItem(page, { layerId: 'rivers', matchText: riverQuery });
    await waitMapSettled(page);
    const riverPinned = await page.evaluate(() => {
      const el = document.getElementById('atlas-search-pinned');
      return {
        visible: Boolean(el && !el.hidden && el.getBoundingClientRect().width > 0),
        text: (el?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
      };
    });
    add(
      `coastal: searching river "${riverQuery}" opens #atlas-search-pinned (tooltip mode)`,
      riverHits.length > 0 && Boolean(riverPicked) && riverPinned.visible,
      JSON.stringify({ riverQuery, hits: riverHits.length, riverPicked, riverPinned })
    );

    add('coastal: no page / console errors', mon.errors.length === 0, mon.errors.join('; '));
    add('coastal: no external requests', mon.external.length === 0, mon.external.join('; '));
    add('coastal: no failed requests', mon.failed.length === 0, mon.failed.join('; '));
    await page.close();
  } finally {
    await coastalServer.close().catch(() => {});
  }
} finally {
  await browser.close().catch(() => {});
}

const failedChecks = checks.filter((c) => !c.pass);
console.log(`\nSearch QA checks: ${checks.length - failedChecks.length}/${checks.length} passed`);
if (failedChecks.length) process.exit(1);
