#!/usr/bin/env node
/*
 * Browser checks for the Map Atlas catalog page (map-atlas/index.html).
 * Run via `node scripts/check-atlas-catalog.mjs` or as part of verify-release.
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
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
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

  const res = await page.goto(`${server.url}/map-atlas/index.html`, { waitUntil: 'load', timeout: 60000 });
  add('catalog responds 200', res && res.status() === 200);
  await page.waitForSelector('.layer-card', { timeout: 10000 });
  await page.waitForTimeout(500);

  // Walk the page so lazy images load, then verify all images decode.
  await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    const step = 600;
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(800);

  const initial = await page.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent.trim(),
    sectionHeadings: [...document.querySelectorAll('.section-head h2')].map((h) => h.textContent.trim()),
    heroStats: [...document.querySelectorAll('.hero-stats .num')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
    chips: [...document.querySelectorAll('.filter-chip')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    layerCards: document.querySelectorAll('.layer-card').length,
    groups: document.querySelectorAll('.layer-group').length,
    styleCards: document.querySelectorAll('.style-card').length,
    worksCards: document.querySelectorAll('.work-card').length,
    stageNote: document.querySelector('#stage-note')?.textContent || '',
    countText: document.querySelector('#layer-count')?.textContent || '',
    brokenImages: [...document.images].filter((img) => !(img.complete && img.naturalWidth > 0)).map((img) => img.getAttribute('src')),
    totalImages: document.images.length,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    platformLink: document.querySelector('.foot-links a[href="../index.html"]')?.getAttribute('href'),
  }));
  add('title & hero structure', /Map Atlas/.test(initial.title) && /资产/.test(initial.h1 || ''), `${initial.title} | ${initial.h1}`);
  add('four catalogue sections rendered', initial.sectionHeadings.length === 4, initial.sectionHeadings.join(' / '));
  add('hero stats show 10 / 42 / 6 / 39', initial.heroStats.join('|') === '10张|42个|6种|39个', initial.heroStats.join(', '));
  add('42 layer packages in 9 groups', initial.layerCards === 42 && initial.groups === 9, `${initial.layerCards} cards / ${initial.groups} groups · ${initial.countText}`);
  add('filter chips cover all groups', initial.chips.length === 10 && initial.chips[0].startsWith('全部 42'), initial.chips.join(' · '));
  add('6 map styles + 2 stage catalogue entries', initial.styleCards === 6 && /silk-stage/.test(initial.stageNote) && /silk-slip/.test(initial.stageNote), `${initial.styleCards} style cards`);
  add('5 works / archived cards incl. global oil & gas', initial.worksCards === 5);
  add('all images load (incl. lazy style previews)', initial.brokenImages.length === 0, `${initial.totalImages} images, broken: ${initial.brokenImages.join(', ') || 'none'}`);
  add('desktop has no horizontal overflow', initial.overflowX <= 1, `overflow=${initial.overflowX}px`);

  // Layer filters: group chip
  await page.locator('.filter-chip[data-group="coastal"]').click();
  await page.waitForTimeout(200);
  const coastal = await page.evaluate(() => ({
    cards: document.querySelectorAll('.layer-card').length,
    groups: [...document.querySelectorAll('.layer-group summary h3')].map((h) => h.textContent.trim()),
    count: document.querySelector('#layer-count')?.textContent,
  }));
  add('group filter coastal shows 13 packages', coastal.cards === 13 && coastal.groups.length === 1 && /13 \/ 42/.test(coastal.count || ''), JSON.stringify(coastal));
  await page.locator('.filter-chip[data-group="all"]').click();
  await page.waitForTimeout(150);

  // Search + clear
  await page.locator('#layer-search').fill('热流');
  await page.waitForTimeout(200);
  const search = await page.evaluate(() => ({
    cards: document.querySelectorAll('.layer-card').length,
    ids: [...document.querySelectorAll('.layer-card')].map((c) => c.dataset.layerId),
  }));
  add('search finds heat-flow layers', search.cards >= 2 && search.ids.includes('geothermal-heatflow'), JSON.stringify(search));
  await page.locator('#layer-search').fill('zzzz-none');
  await page.waitForTimeout(200);
  const empty = await page.evaluate(() => Boolean(document.querySelector('#layer-clear')));
  add('empty search offers clear action', empty);
  await page.locator('#layer-clear').click();
  await page.waitForTimeout(200);
  const restored = await page.evaluate(() => document.querySelectorAll('.layer-card').length);
  add('clear filter restores 42 packages', restored === 42, `${restored} cards`);

  // Recipe filter
  await page.locator('#layer-recipe').selectOption('labels');
  await page.waitForTimeout(200);
  const labels = await page.evaluate(() => ({
    cards: document.querySelectorAll('.layer-card').length,
    recipes: [...new Set([...document.querySelectorAll('.layer-card .pill.recipe')].map((x) => x.textContent.trim()))],
  }));
  add('recipe filter labels shows 7 label packages', labels.cards === 7 && labels.recipes.length === 1 && labels.recipes[0] === 'labels', JSON.stringify(labels));
  await page.locator('#layer-recipe').selectOption('all');
  await page.waitForTimeout(150);

  // Copy use snippet
  const firstCopy = page.locator('.copy-use').first();
  await firstCopy.click();
  await page.waitForTimeout(250);
  const copyText = (await firstCopy.textContent()) || '';
  add('copy use snippet gives feedback', /已复制/.test(copyText), copyText);

  // Style card links to plate with ?style=
  const styleLink = await page.locator('.style-link').first().getAttribute('href');
  add('style card opens example plate with ?style=', /coastal-cities\/atlas\/plates\/coastal-china-overview\/index\.html\?lang=zh&style=atlas-coast/.test(styleLink || ''), styleLink || '');

  add('no page / console errors', errors.length === 0, errors.join('; '));
  add('no external requests', external.length === 0, external.join('; '));
  add('no failed requests', failed.length === 0, failed.join('; '));
  await context.close();

  // Mobile layout
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const mErrors = [];
  mobile.on('pageerror', (error) => mErrors.push(String(error)));
  mobile.on('console', (message) => { if (message.type() === 'error') mErrors.push('console: ' + message.text()); });
  await mobile.goto(`${server.url}/map-atlas/index.html`, { waitUntil: 'load', timeout: 60000 });
  await mobile.waitForSelector('.layer-card', { timeout: 10000 });
  await mobile.waitForTimeout(500);
  const mom = await mobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    layerCards: document.querySelectorAll('.layer-card').length,
    styleCards: document.querySelectorAll('.style-card').length,
    navDisplay: getComputedStyle(document.querySelector('.topnav')).display,
  }));
  add('mobile has no horizontal overflow', mom.overflowX <= 1 && mom.layerCards === 42 && mom.styleCards === 6, JSON.stringify(mom));
  add('mobile has no page errors', mErrors.length === 0, mErrors.join('; '));
  await mobile.close();
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}

const failed = checks.filter((c) => !c.pass);
console.log(`Catalog checks: ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length) process.exit(1);
