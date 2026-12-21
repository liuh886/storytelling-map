#!/usr/bin/env node
/*
 * Interaction & integration checks for the merged site.
 *
 * Covers things the screenshot matrix does not:
 *   - root portal links resolve with a plain static server
 *   - clicking a person marker opens the chapter-specific card, dives to 特写,
 *     pauses/returns the shot, and closes via Escape / button / back button
 *   - off-frame people open the card without moving the map
 *   - the card stays inside the 390 x 844 viewport with 44px controls
 *   - when WebGL is unavailable the fallback panel links to the legacy Act 1,
 *     Chongzhen chapter and portal
 *
 * Run from living-atlas/ after `npm run build` (or from the repository root
 * with the longer path):
 *   node qa/interactions.mjs                       # cwd: living-atlas/
 *   node living-atlas/qa/interactions.mjs          # cwd: repo root
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const QA_DIR = path.dirname(fileURLToPath(import.meta.url));
const ATLAS_ROOT = path.resolve(QA_DIR, '..');
const REPO_ROOT = path.resolve(ATLAS_ROOT, '..');
const DIST = path.join(ATLAS_ROOT, 'dist', 'index.html');

if (!fs.existsSync(DIST)) {
  console.error('Missing living-atlas/dist/index.html — run `npm run build` first.');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
};

function startServer(root) {
  const server = http.createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      let file = path.resolve(root, `.${urlPath}`);
      if (!file.startsWith(root)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        file = path.join(file, 'index.html');
      }
      if (!fs.existsSync(file)) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(file).pipe(res);
    } catch (error) {
      res.writeHead(500);
      res.end(String(error && error.message));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const checks = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function inside(rect, width, height, tolerance = 1) {
  return (
    rect.x >= -tolerance &&
    rect.y >= -tolerance &&
    rect.x + rect.w <= width + tolerance &&
    rect.y + rect.h <= height + tolerance
  );
}

const server = await startServer(REPO_ROOT);
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome',
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  /* ---------------------------- portal ---------------------------- */
  const portal = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const portalErrors = [];
  portal.on('pageerror', (e) => portalErrors.push(String(e)));
  const portalResponse = await portal.goto(`${base}/index.html`, { waitUntil: 'load' });
  check('portal responds 200', portalResponse && portalResponse.status() === 200);
  check('portal title', (await portal.title()).includes('会讲故事的地图'));
  const portalOverflow = await portal.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  check('portal has no horizontal overflow (1440)', portalOverflow <= 1, `overflow=${portalOverflow}px`);
  check('portal has no page errors', portalErrors.length === 0, portalErrors.join('; '));

  const requiredLinks = [
    'living-atlas/index.html',
    'chongzhen/index.html',
    'chongzhen/roleplay.html',
    'coastal-cities/atlas/index.html',
    'coastal-cities/index.html',
    'map-atlas/index.html',
    'global-oil-gas/index.html',
    'atlas-pilots/index.html',
  ];
  const portalHrefs = await portal.evaluate(() =>
    Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'))
  );
  for (const href of requiredLinks) {
    check(`portal links ${href}`, portalHrefs.includes(href), `hrefs=${portalHrefs.length}`);
    const res = await fetch(`${base}/${href}`, { method: 'HEAD' });
    check(`target ${href} serves 200`, res.status === 200, `status=${res.status}`);
  }
  const homeLinks = await portal.evaluate(() =>
    Array.from(document.querySelectorAll('.actions .btn')).map((a) => a.getAttribute('href'))
  );
  check(
    'portal primary CTAs point to living-atlas, chongzhen, coastal atlas, catalog',
    ['living-atlas/index.html', 'chongzhen/index.html', 'coastal-cities/atlas/index.html', 'map-atlas/index.html'].every((h) => homeLinks.includes(h)),
    homeLinks.join(', ')
  );

  await portal.setViewportSize({ width: 390, height: 844 });
  await portal.waitForTimeout(120);
  const portalMobileOverflow = await portal.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  check('portal has no horizontal overflow (390)', portalMobileOverflow <= 1, `overflow=${portalMobileOverflow}px`);
  const portalTapTargets = await portal.evaluate(() =>
    Array.from(document.querySelectorAll('.actions .btn')).map((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    })
  );
  check(
    'portal mobile buttons >= 44px tall',
    portalTapTargets.length >= 3 && portalTapTargets.every((r) => r.h >= 44),
    JSON.stringify(portalTapTargets)
  );
  await portal.close();

  /* ------------------------ living-atlas desktop ------------------------ */
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(`${base}/living-atlas/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__atlas && window.__atlas.ready, null, { timeout: 30000 });
  await page.waitForFunction(() => !window.__atlas.getState().transitioning, null, { timeout: 30000 });
  await page.waitForTimeout(900);

  const marker = await page.evaluate(() => window.__atlas.getMarkerScreen('person', 'person-0'));
  check('person-0 marker visible on canvas', marker && marker.visible && marker.opacity > 0.1, JSON.stringify(marker));
  await page.mouse.move(marker.screenX, marker.screenY);
  await page.waitForTimeout(60);
  await page.mouse.click(marker.screenX, marker.screenY);
  await page.waitForTimeout(300);

  const card = await page.evaluate(() => window.__atlas.getPersonCard());
  check('clicking a marker opens person card', !!card && card.open && !card.hidden, JSON.stringify(card));
  check(
    'person card shows chapter-specific record',
    card && card.name === '努尔哈赤' && card.place === '赫图阿拉' && card.status.includes('十三副甲'),
    card ? `${card.name} | ${card.place} | ${card.status.slice(0, 18)}` : 'none'
  );
  check('person card dives to 特写 (shot 4)', card && card.shot === 4, `shot=${card && card.shot}`);
  check(
    'person card stays inside 1440x900 viewport',
    card && inside(card.rect, 1440, 900),
    card ? JSON.stringify(card.rect) : 'none'
  );
  const closeBox = await page.locator('#person-close').boundingBox();
  check('person close button is clickable', closeBox && closeBox.width >= 30 && closeBox.height >= 30, JSON.stringify(closeBox));

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const afterEsc = await page.evaluate(() => ({
    card: window.__atlas.getPersonCard(),
    shot: window.__atlas.getState().shot,
    hidden: document.getElementById('person-card').hidden,
  }));
  check('Escape closes card and restores shot', !afterEsc.card && afterEsc.hidden && afterEsc.shot === 0, JSON.stringify(afterEsc));

  /* Re-open and close through the visible button. */
  const markerAgain = await page.evaluate(() => window.__atlas.getMarkerScreen('person', 'person-0'));
  await page.mouse.move(markerAgain.screenX, markerAgain.screenY);
  await page.waitForTimeout(60);
  await page.mouse.click(markerAgain.screenX, markerAgain.screenY);
  await page.waitForTimeout(250);
  const reopened = await page.evaluate(() => window.__atlas.getPersonCard());
  check('marker click reopens person card', !!reopened && reopened.open);
  await page.locator('#person-back').click();
  await page.waitForTimeout(200);
  const afterBack = await page.evaluate(() => ({
    card: window.__atlas.getPersonCard(),
    shot: window.__atlas.getState().shot,
  }));
  check('回到原镜头 closes card and restores shot', !afterBack.card && afterBack.shot === 0, JSON.stringify(afterBack));

  /* Off-frame person: the 域外 strip's individual entries are real buttons
   * (chapter 1 has six off-frame people, so no region grouping collapses them). */
  const edgeButtons = await page.locator('.sml-edge-button').allTextContents();
  check(
    'chapter 1 off-frame strip exposes clickable people',
    edgeButtons.length === 6 && edgeButtons.some((t) => t.includes('袁崇焕')),
    edgeButtons.join(' | ')
  );
  await page.locator('.sml-edge-button', { hasText: '袁崇焕' }).click();
  await page.waitForTimeout(200);
  const offFrame = await page.evaluate(() => ({
    card: window.__atlas.getPersonCard(),
    shot: window.__atlas.getState().shot,
  }));
  check(
    'off-frame person opens card without camera dive',
    offFrame.card && offFrame.card.name === '袁崇焕' && offFrame.shot === 0,
    JSON.stringify(offFrame)
  );
  await page.locator('#person-close').click();
  await page.waitForTimeout(160);
  check('close button hides card', await page.evaluate(() => document.getElementById('person-card').hidden));
  check('living-atlas has no page errors', pageErrors.length === 0, pageErrors.join('; '));
  await page.close();

  /* ------------------------- living-atlas mobile ------------------------- */
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await mobile.goto(`${base}/living-atlas/index.html`, { waitUntil: 'load' });
  await mobile.waitForFunction(() => window.__atlas && window.__atlas.ready, null, { timeout: 30000 });
  await mobile.waitForFunction(() => !window.__atlas.getState().transitioning, null, { timeout: 30000 });
  await mobile.waitForTimeout(500);
  const mobileMarker = await mobile.evaluate(() => window.__atlas.getMarkerScreen('person', 'person-0'));
  check('mobile marker visible', mobileMarker && mobileMarker.visible && mobileMarker.opacity > 0.1, JSON.stringify(mobileMarker));
  await mobile.touchscreen.tap(mobileMarker.screenX, mobileMarker.screenY);
  await mobile.waitForTimeout(300);
  const mobileCard = await mobile.evaluate(() => window.__atlas.getPersonCard());
  check(
    'mobile tap opens person card within 390x844',
    mobileCard && mobileCard.open && inside(mobileCard.rect, 390, 844),
    mobileCard ? JSON.stringify(mobileCard.rect) : 'none'
  );
  const mobileTargets = await mobile.evaluate(() => {
    const close = document.getElementById('person-close').getBoundingClientRect();
    const back = document.getElementById('person-back').getBoundingClientRect();
    return {
      close: { w: close.width, h: close.height },
      back: { w: back.width, h: back.height },
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    'mobile card controls >= 44px and no horizontal overflow',
    mobileTargets.close.w >= 44 &&
      mobileTargets.close.h >= 44 &&
      mobileTargets.back.h >= 44 &&
      mobileTargets.overflow <= 1,
    JSON.stringify(mobileTargets)
  );
  await mobile.locator('#person-back').tap();
  await mobile.waitForTimeout(200);
  check('mobile 回到原镜头 closes card', await mobile.evaluate(() => window.__atlas.getPersonCard() === null));
  await mobile.close();

  /* ------------------------ landscape phone ------------------------ */
  const landscape = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  await landscape.goto(`${base}/living-atlas/index.html`, { waitUntil: 'load' });
  await landscape.waitForFunction(() => window.__atlas && window.__atlas.ready, null, { timeout: 30000 });
  await landscape.waitForFunction(() => !window.__atlas.getState().transitioning, null, { timeout: 30000 });
  await landscape.evaluate(() => window.__atlas.selectPerson(0));
  await landscape.waitForTimeout(1250);
  const landscapeCard = await landscape.evaluate(() => window.__atlas.getPersonCard());
  const landscapeBack = await landscape.locator('#person-back').boundingBox();
  check(
    'landscape 844x390 person card stays in viewport and back button is reachable',
    landscapeCard &&
      inside(landscapeCard.rect, 844, 390) &&
      landscapeBack &&
      landscapeBack.y >= 0 &&
      landscapeBack.y + landscapeBack.height <= 390,
    JSON.stringify({ card: landscapeCard && landscapeCard.rect, back: landscapeBack })
  );
  await landscape.close();

  /* --------------------------- keyboard --------------------------- */
  const keys = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await keys.goto(`${base}/living-atlas/index.html`, { waitUntil: 'load' });
  await keys.waitForFunction(() => window.__atlas && window.__atlas.ready, null, { timeout: 30000 });
  await keys.waitForFunction(() => !window.__atlas.getState().transitioning, null, { timeout: 30000 });
  await keys.locator('#shots button').first().focus();
  await keys.keyboard.press('Space');
  await keys.waitForTimeout(150);
  const afterButtonSpace = await keys.evaluate(() => window.__atlas.getPlayback());
  check(
    'Space on a focused control does not start playback',
    afterButtonSpace && afterButtonSpace.playing === false,
    JSON.stringify({ playing: afterButtonSpace && afterButtonSpace.playing })
  );
  await keys.close();

  /* ------------------------- WebGL fallback ------------------------- */
  const fallback = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  await fallback.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function patched(type, ...args) {
      if (String(type).includes('webgl')) return null;
      return original.call(this, type, ...args);
    };
  });
  await fallback.goto(`${base}/living-atlas/index.html`, { waitUntil: 'load' });
  await fallback.waitForSelector('.fatal-panel', { timeout: 15000 });
  const fatal = await fallback.evaluate(() => ({
    text: document.querySelector('.fatal-panel')?.textContent || '',
    links: Array.from(document.querySelectorAll('.fatal-panel a')).map((a) => a.getAttribute('href')),
  }));
  check(
    'WebGL failure shows fallback links',
    fatal.links.includes('../chongzhen/index.html') &&
      fatal.links.includes('../index.html'),
    fatal.links.join(', ')
  );
  await fallback.close();

  /* ------------------- dist copy relative links ------------------- */
  const distPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await distPage.goto(`${base}/living-atlas/dist/index.html`, { waitUntil: 'load' });
  const distLinks = await distPage.evaluate(() => ({
    shortcut: document.getElementById('portal-shortcut')?.getAttribute('href') || '',
    legend: Array.from(document.querySelectorAll('.legend-link')).map((a) => a.getAttribute('href')),
  }));
  check(
    'dist copy rewrites repo links one level deeper',
    distLinks.shortcut === '../../index.html' &&
      distLinks.legend.length >= 4 &&
      distLinks.legend.every((h) => h.startsWith('../../')),
    JSON.stringify(distLinks)
  );
  await distPage.close();

  const failed = checks.filter((c) => !c.pass);
  console.log(`\nInteraction checks: ${checks.length - failed.length} passed, ${failed.length} failed`);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  if (browser) await browser.close();
  server.close();
}
