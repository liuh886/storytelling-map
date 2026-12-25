#!/usr/bin/env node
/*
 * Browser E2E & screenshot QA checks for Windy-grade ocean wind & currents:
 * verifies heat + particle canvases, frosted HUD, cursor weather probe,
 * GFS <-> ASCAT switching, regional high-res LOD crops (South China Sea,
 * North Sea, Kuroshio currents), clean hiding when layers are off, mobile
 * viewport fit, and zero console/page/external/failed errors.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../atlas-engine/node_modules/playwright-core/index.mjs';
import { startStaticServer } from '../atlas-engine/src/engine/serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultWebDir = path.join(ROOT, 'atlas-output', 'global-oil-gas', 'web');
const fallbackWebDir = path.join(ROOT, 'global-oil-gas');
const webDir = process.env.ATLAS_WEB_DIR
  ? path.resolve(process.env.ATLAS_WEB_DIR)
  : (fs.existsSync(path.join(defaultWebDir, 'index.html')) ? defaultWebDir : fallbackWebDir);
const outDir = process.env.ATLAS_WINDY_OUT
  ? path.resolve(process.env.ATLAS_WINDY_OUT)
  : path.join(ROOT, 'atlas-output', 'windy-qa');
fs.mkdirSync(outDir, { recursive: true });

const checks = [];
const add = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const waitAnimationFrames = (page, count = 4) =>
  page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count
  );

const server = await startStaticServer(webDir);
const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const external = [];
  const failed = [];
  const vfResponses = [];

  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push('console: ' + message.text());
  });
  page.on('requestfailed', (request) => failed.push(request.url()));
  page.on('request', (request) => {
    const raw = request.url();
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return;
    const url = new URL(raw);
    if (url.hostname !== '127.0.0.1') external.push(raw);
  });
  page.on('response', (response) => {
    const raw = response.url();
    if (/\/data\/vf-[\w.-]+\.png/i.test(raw)) {
      const url = new URL(raw);
      vfResponses.push({
        path: url.pathname,
        status: response.status(),
        local: url.hostname === '127.0.0.1',
      });
    }
  });

  const res = await page.goto(`${server.url}/index.html`, { waitUntil: 'load', timeout: 60000 });
  add('map page responds 200', res && res.status() === 200, `${webDir}`);
  await page.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await page.waitForTimeout(600);

  // 1) Turn ON ocean-wind at global view
  await page.evaluate(async () => {
    const input = document.querySelector('input[data-layer-toggle="ocean-wind"]');
    if (input) {
      if (!input.checked) input.click();
    } else {
      window.__atlas.setLayerVisibility('ocean-wind', true);
    }
    await window.__atlas.whenLayersReady?.();
  });
  await page.waitForFunction(
    () => {
      const heat = document.querySelector('.atlas-windy-heat');
      const particles = document.querySelector('.atlas-windy-particles');
      const hud = document.getElementById('atlas-windy-hud');
      return Boolean(
        heat && heat.width > 0 && heat.height > 0 &&
        particles && particles.width > 0 && particles.height > 0 &&
        hud && !hud.hidden && getComputedStyle(hud).display !== 'none'
      );
    },
    null,
    { timeout: 25000 }
  );
  await waitAnimationFrames(page, 8);
  await page.waitForTimeout(700);

  const globalCheck = await page.evaluate(() => {
    const heat = document.querySelector('.atlas-windy-heat');
    const particles = document.querySelector('.atlas-windy-particles');
    const hud = document.getElementById('atlas-windy-hud');
    const legend = document.querySelector('.atlas-legend');
    const source = document.getElementById('atlas-source-card');
    const hr = hud.getBoundingClientRect();
    const lr = legend?.getBoundingClientRect();
    const sr = source?.getBoundingClientRect();
    const overlaps = (a, b) =>
      Boolean(a && b && a.width > 0 && b.width > 0 && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    return {
      heatSize: [heat.width, heat.height],
      particleSize: [particles.width, particles.height],
      hudRect: { left: Math.round(hr.left), right: Math.round(hr.right), top: Math.round(hr.top), bottom: Math.round(hr.bottom), width: Math.round(hr.width) },
      inViewport: hr.left >= 0 && hr.right <= window.innerWidth && hr.top >= 0 && hr.bottom <= window.innerHeight,
      clearsLegend: !overlaps(hr, lr),
      clearsSource: !overlaps(hr, sr),
      state: window.__atlas.getWindyState?.() || null,
    };
  });
  add(
    'ocean-wind enables Windy canvases, HUD clears bottom panels, zero external requests',
    globalCheck.inViewport && globalCheck.clearsLegend && globalCheck.clearsSource && external.length === 0,
    JSON.stringify(globalCheck)
  );
  await page.screenshot({ path: path.join(outDir, 'windy-global.png'), timeout: 30000 });

  // 2) Hover over Pacific Ocean -> assert live probe readout
  const pacificPt = await page.evaluate(() => {
    const candidates = [[-150, 20], [-140, 10], [175, 18], [-160, 28]];
    const hud = document.getElementById('atlas-windy-hud')?.getBoundingClientRect();
    const legend = document.querySelector('.atlas-legend')?.getBoundingClientRect();
    const inRect = (r, x, y) => r && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8;
    for (const [lon, lat] of candidates) {
      const p = window.__atlas.map.project([lon, lat]);
      if (p.x > 300 && p.x < window.innerWidth - 120 && p.y > 140 && p.y < window.innerHeight - 160 && !inRect(hud, p.x, p.y) && !inRect(legend, p.x, p.y)) {
        return { lon, lat, x: Math.round(p.x), y: Math.round(p.y) };
      }
    }
    const p = window.__atlas.map.project([-150, 20]);
    return { lon: -150, lat: 20, x: Math.round(p.x), y: Math.round(p.y) };
  });
  await page.mouse.move(pacificPt.x, pacificPt.y, { steps: 4 });
  await page.waitForTimeout(300);
  const probeCheck = await page.evaluate(({ lon, lat }) => {
    const probeEl = document.querySelector('.atlas-windy-probe');
    const text = probeEl?.textContent?.trim() || '';
    const apiSample = typeof window.__atlas.probeWeather === 'function'
      ? window.__atlas.probeWeather(lon, lat)
      : null;
    return { text, apiSample };
  }, pacificPt);
  const probeHasSpeedDir = /m\/s|kt|km\/h|kn/i.test(probeCheck.text) && /(?:°|[NESW]{1,2}|[东北西南]{1,2})/i.test(probeCheck.text);
  const apiHasSample = Boolean(probeCheck.apiSample && Number.isFinite(Number(probeCheck.apiSample.speed ?? probeCheck.apiSample.speedMs ?? probeCheck.apiSample.magnitude)));
  add(
    'hovering Pacific Ocean displays live wind speed & direction probe',
    probeHasSpeedDir || apiHasSample,
    JSON.stringify({ point: pacificPt, ...probeCheck })
  );

  // 3) Switch wind source to ASCAT -> capture -> switch back to GFS
  const clickSource = async (target) => {
    const clicked = await page.evaluate((src) => {
      const selectors = [
        `.atlas-windy-src-btn[data-wind-source="${src}"]`,
        `.atlas-windy-src-btn[data-source="${src}"]`,
        `.atlas-windy-src-btn[data-windy-source="${src}"]`,
      ];
      for (const sel of selectors) {
        const btn = document.querySelector(sel);
        if (btn) { btn.click(); return true; }
      }
      const re = new RegExp(src, 'i');
      const fallback = [...document.querySelectorAll('.atlas-windy-src-btn')].find((el) => re.test(el.textContent || ''));
      if (fallback) { fallback.click(); return true; }
      return false;
    }, target);
    if (!clicked) return false;
    await page.waitForFunction(
      (src) => window.__atlas.getWindyState?.()?.windSource === src,
      target,
      { timeout: 15000 }
    ).catch(() => {});
    await waitAnimationFrames(page, 6);
    await page.waitForTimeout(550);
    return true;
  };
  const switchedAscat = await clickSource('ascat');
  const ascatState = await page.evaluate(() => window.__atlas.getWindyState?.() || null);
  add(
    'switches wind source to ASCAT',
    switchedAscat && ascatState?.windSource === 'ascat',
    JSON.stringify(ascatState)
  );
  await page.screenshot({ path: path.join(outDir, 'windy-ascat.png'), timeout: 30000 });

  const switchedGfs = await clickSource('gfs');
  const gfsState = await page.evaluate(() => window.__atlas.getWindyState?.() || null);
  add(
    'switches wind source back to GFS',
    switchedGfs && gfsState?.windSource === 'gfs',
    JSON.stringify(gfsState)
  );

  // 4) Zoom into South China Sea -> assert china-seas regional LOD activates
  await page.evaluate(() => {
    window.__atlas.map.jumpTo({ center: [115, 19], zoom: 4.6 });
  });
  await page.waitForFunction(
    () => {
      const badge = document.querySelector('.atlas-windy-lod.is-highres');
      const state = window.__atlas.getWindyState?.() || null;
      return Boolean(badge && /china-seas/i.test(JSON.stringify(state)));
    },
    null,
    { timeout: 20000 }
  ).catch(() => {});
  await waitAnimationFrames(page, 8);
  await page.waitForTimeout(600);
  const scsCheck = await page.evaluate(() => ({
    highResBadge: Boolean(document.querySelector('.atlas-windy-lod.is-highres')),
    badgeText: document.querySelector('.atlas-windy-lod')?.textContent?.trim() || '',
    state: window.__atlas.getWindyState?.() || null,
  }));
  const scsFetchOk = vfResponses.some((r) => /china-seas/i.test(r.path) && r.local && (r.status === 200 || r.status === 304));
  add(
    'South China Sea zoom activates china-seas high-res LOD locally',
    scsCheck.highResBadge && /china-seas/i.test(JSON.stringify(scsCheck.state)) && scsFetchOk,
    JSON.stringify({ ...scsCheck, scsFetchOk })
  );
  await page.screenshot({ path: path.join(outDir, 'windy-china-seas-zoom.png'), timeout: 30000 });

  // 5) Zoom into North Sea -> assert north-sea regional LOD activates
  await page.evaluate(() => {
    window.__atlas.map.jumpTo({ center: [3, 56], zoom: 4.8 });
  });
  await page.waitForFunction(
    () => {
      const badge = document.querySelector('.atlas-windy-lod.is-highres');
      const state = window.__atlas.getWindyState?.() || null;
      return Boolean(badge && /north-sea/i.test(JSON.stringify(state)));
    },
    null,
    { timeout: 20000 }
  ).catch(() => {});
  await waitAnimationFrames(page, 8);
  await page.waitForTimeout(600);
  const nsCheck = await page.evaluate(() => ({
    highResBadge: Boolean(document.querySelector('.atlas-windy-lod.is-highres')),
    badgeText: document.querySelector('.atlas-windy-lod')?.textContent?.trim() || '',
    state: window.__atlas.getWindyState?.() || null,
  }));
  const nsFetchOk = vfResponses.some((r) => /north-sea/i.test(r.path) && r.local && (r.status === 200 || r.status === 304));
  add(
    'North Sea zoom activates north-sea high-res LOD locally',
    nsCheck.highResBadge && /north-sea/i.test(JSON.stringify(nsCheck.state)) && nsFetchOk,
    JSON.stringify({ ...nsCheck, nsFetchOk })
  );
  await page.screenshot({ path: path.join(outDir, 'windy-north-sea-zoom.png'), timeout: 30000 });

  // 6) Turn OFF ocean-wind & turn ON ocean-currents over Western Pacific / Kuroshio
  await page.evaluate(async () => {
    const toggle = (id, on) => {
      const input = document.querySelector(`input[data-layer-toggle="${id}"]`);
      if (input) {
        if (input.checked !== on) input.click();
      } else {
        window.__atlas.setLayerVisibility(id, on);
      }
    };
    toggle('ocean-wind', false);
    toggle('ocean-currents', true);
    window.__atlas.map.jumpTo({ center: [128, 25], zoom: 4.3 });
    await window.__atlas.whenLayersReady?.();
  });
  await page.waitForFunction(
    () => {
      const hud = document.getElementById('atlas-windy-hud');
      const badge = document.querySelector('.atlas-windy-lod.is-highres');
      return Boolean(hud && !hud.hidden && getComputedStyle(hud).display !== 'none' && badge);
    },
    null,
    { timeout: 20000 }
  ).catch(() => {});
  await waitAnimationFrames(page, 8);
  await page.waitForTimeout(700);
  const currentsCheck = await page.evaluate(() => {
    const hud = document.getElementById('atlas-windy-hud');
    return {
      hudVisible: Boolean(hud && !hud.hidden && getComputedStyle(hud).display !== 'none'),
      hudText: hud?.textContent?.trim().slice(0, 140) || '',
      highResBadge: Boolean(document.querySelector('.atlas-windy-lod.is-highres')),
      state: window.__atlas.getWindyState?.() || null,
    };
  });
  const currentsFetchOk = vfResponses.some((r) => /current/i.test(r.path) && r.local && (r.status === 200 || r.status === 304));
  add(
    'ocean-currents over Kuroshio activates currents HUD & high-res regional LOD',
    currentsCheck.hudVisible && currentsCheck.highResBadge && currentsFetchOk,
    JSON.stringify({ ...currentsCheck, currentsFetchOk })
  );
  await page.screenshot({ path: path.join(outDir, 'windy-currents-kuroshio.png'), timeout: 30000 });

  // 7) Turn OFF both -> HUD hides cleanly
  await page.evaluate(() => {
    const toggle = (id, on) => {
      const input = document.querySelector(`input[data-layer-toggle="${id}"]`);
      if (input) {
        if (input.checked !== on) input.click();
      } else {
        window.__atlas.setLayerVisibility(id, on);
      }
    };
    toggle('ocean-wind', false);
    toggle('ocean-currents', false);
  });
  await page.waitForTimeout(250);
  const hiddenCheck = await page.evaluate(() => {
    const hud = document.getElementById('atlas-windy-hud');
    return !hud || hud.hidden || getComputedStyle(hud).display === 'none';
  });
  add('turning off wind and currents hides Windy HUD cleanly', hiddenCheck);

  add('desktop has zero console/page errors', errors.length === 0, errors.join('; '));
  add('desktop has zero external requests', external.length === 0, external.join('; '));
  add('desktop has zero failed requests', failed.length === 0, failed.join('; '));
  await page.close();

  // 8) Mobile 390x844 with ocean-wind ON
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const mErrors = [];
  const mExternal = [];
  const mFailed = [];
  mobile.on('pageerror', (error) => mErrors.push(String(error)));
  mobile.on('console', (message) => {
    if (message.type() === 'error') mErrors.push('console: ' + message.text());
  });
  mobile.on('requestfailed', (request) => mFailed.push(request.url()));
  mobile.on('request', (request) => {
    const raw = request.url();
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return;
    const url = new URL(raw);
    if (url.hostname !== '127.0.0.1') mExternal.push(raw);
  });

  await mobile.goto(`${server.url}/index.html`, { waitUntil: 'load', timeout: 60000 });
  await mobile.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
  await mobile.evaluate(async () => {
    const input = document.querySelector('input[data-layer-toggle="ocean-wind"]');
    if (input) {
      if (!input.checked) input.click();
    } else {
      window.__atlas.setLayerVisibility('ocean-wind', true);
    }
    await window.__atlas.whenLayersReady?.();
  });
  await mobile.waitForFunction(
    () => {
      const hud = document.getElementById('atlas-windy-hud');
      return Boolean(hud && !hud.hidden && getComputedStyle(hud).display !== 'none');
    },
    null,
    { timeout: 20000 }
  );
  await waitAnimationFrames(mobile, 6);
  await mobile.waitForTimeout(500);
  const mobileCheck = await mobile.evaluate(() => {
    const hud = document.getElementById('atlas-windy-hud');
    const r = hud.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      hudRect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) },
      fitsViewport: r.left >= -1 && r.right <= window.innerWidth + 1 && r.top >= -1 && r.bottom <= window.innerHeight + 1,
    };
  });
  add(
    'mobile 390x844 has zero horizontal overflow and Windy HUD fits viewport',
    mobileCheck.overflowX <= 1 && mobileCheck.fitsViewport,
    JSON.stringify(mobileCheck)
  );
  await mobile.screenshot({ path: path.join(outDir, 'windy-mobile.png'), timeout: 30000 });

  add('mobile has zero console/page errors', mErrors.length === 0, mErrors.join('; '));
  add('mobile has zero external requests', mExternal.length === 0, mExternal.join('; '));
  add('mobile has zero failed requests', mFailed.length === 0, mFailed.join('; '));
  await mobile.close();
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}

const failedChecks = checks.filter((c) => !c.pass);
console.log(`Windy QA checks: ${checks.length - failedChecks.length}/${checks.length} passed`);
console.log(`Screenshots saved under: ${outDir}`);
if (failedChecks.length) process.exit(1);
