import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { buildSpec } from './build.mjs';
import { readPngSize, startStaticServer } from './serve.mjs';
import { readJsonFile } from '../spec/ajv.mjs';
import { REPO_ROOT } from '../paths.mjs';

const CHROME_ARGS = ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'];
const DEFAULT_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

function isExternal(url) {
  try {
    const parsed = new URL(url);
    return !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) && !['data:', 'blob:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

/**
 * Build a spec, load its web output in real Chrome at configured viewports,
 * take screenshots, and assert offline / field / legend / link conditions.
 */
export async function qaSpec(specPath, opts = {}) {
  const spec = readJsonFile(specPath);
  const outRoot = opts.outRoot ? path.resolve(opts.outRoot) : path.join(REPO_ROOT, 'atlas-output');
  const build = opts.buildResult || (await buildSpec(specPath, opts));
  const viewports = opts.viewports || spec.qa?.screenshotViewports || DEFAULT_VIEWPORTS;
  const requireNoExternal = opts.requireNoExternalRequests ?? spec.qa?.requireNoExternalRequests ?? true;
  const qaDir = path.join(outRoot, spec.id, 'qa');
  fs.mkdirSync(qaDir, { recursive: true });
  const checks = [];
  const add = (name, pass, detail = '') => checks.push({ name, pass: !!pass, detail });
  add('build completed', build.ok === true, build.webDir);
  add('index.html exists', fs.existsSync(path.join(build.webDir, 'index.html')));
  add('data/map.json exists', fs.existsSync(path.join(build.webDir, 'data/map.json')));

  const server = await startStaticServer(build.webDir);
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome', headless: true, args: CHROME_ARGS });
    for (const viewport of viewports) {
      const label = `${viewport.width}x${viewport.height}`;
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      const externalRequests = [];
      const pageErrors = [];
      const consoleErrors = [];
      page.on('request', (request) => {
        if (isExternal(request.url())) externalRequests.push(request.url());
      });
      page.on('pageerror', (error) => pageErrors.push(String(error)));
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
      });
      const response = await page.goto(`${server.url}/index.html`, { waitUntil: 'load' });
      add(`${label}: HTTP 200`, response && response.status() === 200);
      await page.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout: 45000 });
      await page.evaluate(() => window.__atlas.whenLayersReady());
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const map = window.__atlas && window.__atlas.map;
            let done = false;
            const settle = () => {
              if (done) return;
              done = true;
              const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
              fonts.then(
                () => requestAnimationFrame(() => requestAnimationFrame(resolve)),
                () => requestAnimationFrame(() => requestAnimationFrame(resolve))
              );
            };
            if (!map || typeof map.loaded !== 'function' || map.loaded()) {
              settle();
              return;
            }
            const timer = setTimeout(() => {
              if (!done) reject(new Error('Map did not reach idle during QA'));
            }, 15000);
            map.once('idle', () => {
              clearTimeout(timer);
              settle();
            });
          })
      );
      const state = await page.evaluate(() => {
        const doc = window.__atlas.doc;
        const legendItems = Array.from(document.querySelectorAll('.atlas-legend-list li'));
        return {
          ready: window.__atlas.ready,
          specId: doc.spec.id,
          title: document.getElementById('atlas-title')?.textContent || '',
          subtitle: document.getElementById('atlas-subtitle')?.textContent || '',
          source: document.getElementById('atlas-source')?.textContent || '',
          legendItems: legendItems.length,
          legendTexts: legendItems.map((li) => li.textContent.trim()),
          expectedLegendItems: doc.layers.reduce((sum, layer) => {
            const legend = layer.layerLegend || {};
            const noData =
              doc.spec.legend?.showNoData !== false &&
              legend.missing !== undefined &&
              legend.missing > 0 &&
              legend.noDataColor
                ? 1
                : 0;
            return sum + (legend.items?.length || 0) + noData;
          }, 0),
          layers: doc.layers.map((layer) => ({ id: layer.id, recipe: layer.recipe, stats: layer.stats })),
          mapLoaded: window.__atlas.map ? window.__atlas.map.loaded() : false,
          externalRequests: [],
          horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
          canvas: Boolean(document.querySelector('#atlas-map canvas')),
          anchors: Array.from(document.querySelectorAll('a[href]')).map((a) => {
            const href = a.getAttribute('href') || '';
            if (href.startsWith('#')) {
              return { href, ok: Boolean(document.querySelector(href)) };
            }
            try {
              const resolved = new URL(href, window.location.href);
              const sameOrigin = resolved.origin === window.location.origin;
              return { href, ok: sameOrigin || /^https?:/.test(resolved.protocol) };
            } catch {
              return { href, ok: false };
            }
          }),
        };
      });
      add(`${label}: map ready`, state.ready === true);
      const expectedTitle =
        spec.title && typeof spec.title === 'object'
          ? spec.title[spec.i18n?.default || 'zh'] ?? spec.title.zh ?? Object.values(spec.title)[0]
          : spec.title;
      add(`${label}: title matches spec`, state.title === expectedTitle, `${state.title} vs ${expectedTitle}`);
      add(`${label}: source annotation visible`, state.source.length > 10, state.source.slice(0, 80));
      add(
        `${label}: legend rendered`,
        state.legendItems >= state.expectedLegendItems && state.expectedLegendItems > 0,
        `${state.legendItems} DOM items / ${state.expectedLegendItems} planned`
      );
      add(`${label}: no page errors`, pageErrors.length === 0, pageErrors.join('; '));
      add(`${label}: no console errors`, consoleErrors.length === 0, consoleErrors.join('; '));
      if (requireNoExternal) {
        add(`${label}: no external requests`, externalRequests.length === 0, externalRequests.join('; '));
      }
      add(`${label}: no horizontal overflow`, state.horizontalOverflow <= 1, `overflow=${state.horizontalOverflow}`);
      add(
        `${label}: links and anchors valid`,
        state.anchors.every((anchor) => anchor.ok),
        `${state.anchors.length} anchor(s)`
      );
      const panels = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.atlas-legend, .atlas-source-card')).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            className: el.className,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            left: Math.round(r.left),
            right: Math.round(r.right),
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          };
        })
      );
      add(
        `${label}: info panels fit without clipping`,
        panels.every(
          (panel) =>
            panel.top >= -1 &&
            panel.left >= -1 &&
            panel.right <= viewport.width + 1 &&
            panel.bottom <= viewport.height + 1 &&
            panel.scrollHeight <= panel.clientHeight + 1
        ),
        JSON.stringify(panels.map((panel) => `${panel.className}:${panel.scrollHeight}/${panel.clientHeight}@${panel.top}-${panel.bottom}`))
      );
      const langCheck = await page.evaluate(async () => {
        const nextFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const buttons = Array.from(document.querySelectorAll('.atlas-lang-btn'));
        const byLocale = Object.fromEntries(buttons.map((b) => [b.dataset.locale, b]));
        if (!byLocale.zh || !byLocale.en) {
          return { ok: false, reason: `missing zh/en buttons (${buttons.map((b) => b.dataset.locale).join(',')})` };
        }
        const initial = window.__atlas.getLocale();
        if (initial !== 'zh') {
          byLocale.zh.click();
          await nextFrames();
        }
        const zhTitle = document.getElementById('atlas-title')?.textContent || '';
        byLocale.en.click();
        await nextFrames();
        const enTitle = document.getElementById('atlas-title')?.textContent || '';
        const lang = document.documentElement.lang;
        const enOk = Boolean(enTitle) && enTitle !== zhTitle && lang === 'en';
        if (initial === 'zh') byLocale.zh.click();
        else byLocale.en.click();
        await nextFrames();
        return { ok: enOk, initial, zhTitle, enTitle, lang, buttons: buttons.length };
      });
      add(`${label}: bilingual zh/en switch works`, langCheck.ok, JSON.stringify(langCheck));
      if (spec.styleSwitcher === true) {
        const styleCheck = await page.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('.atlas-style-btn'));
          if (buttons.length < 2) return { ok: false, reason: `missing style buttons (${buttons.length})` };
          const readVars = () =>
            ['--atlas-bg', '--atlas-surface', '--atlas-accent', '--atlas-ink']
              .map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim())
              .join('|');
          const initial = window.__atlas.getStyle();
          const before = readVars();
          const target = buttons.find((button) => button.dataset.styleId !== initial);
          if (!target) return { ok: false, reason: 'no alternative style button', initial };
          target.click();
          const after = window.__atlas.getStyle();
          const afterVars = readVars();
          const themeAttr = document.documentElement.dataset.theme;
          const back = buttons.find((button) => button.dataset.styleId === initial);
          if (back) back.click();
          const restored = window.__atlas.getStyle() === initial;
          return {
            ok: after === target.dataset.styleId && afterVars !== before && themeAttr === target.dataset.styleId && restored,
            initial,
            target: target.dataset.styleId,
            after,
            themeAttr,
            restored,
            buttons: buttons.length,
          };
        });
        add(`${label}: style switch works`, styleCheck.ok, JSON.stringify(styleCheck));
      }

      const settingsCheck = await page.evaluate(async () => {
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const settingsBtn = document.querySelector('[data-control="settings"]');
        const panel = document.getElementById('atlas-settings-panel');
        if (!settingsBtn || !panel) return { ok: false, reason: 'missing settings button or panel' };
        settingsBtn.click();
        await sleep(30);
        const opened = !panel.hidden && settingsBtn.getAttribute('aria-expanded') === 'true';
        const projectionBtns = Array.from(panel.querySelectorAll('[data-projection]'));
        const styleButtons = Array.from(panel.querySelectorAll('.atlas-style-btn'));
        const graticule = panel.querySelector('[data-setting="graticule"]');
        const compass = panel.querySelector('[data-setting="compass"]');
        const scale = panel.querySelector('[data-setting="scale"]');
        const coord = panel.querySelector('[data-setting="coords"]');
        const initialProjection = window.__atlas.getProjection();
        const targetProjection = initialProjection === 'globe' ? 'mercator' : 'globe';
        const targetBtn = projectionBtns.find((b) => b.dataset.projection === targetProjection);
        const backBtn = projectionBtns.find((b) => b.dataset.projection === initialProjection);
        if (targetBtn) targetBtn.click();
        await sleep(120);
        const afterProjection = window.__atlas.getProjection();
        const mapProjection = window.__atlas.map.getProjection()?.type || '';
        if (backBtn) backBtn.click();
        await sleep(120);
        const restoredProjection = window.__atlas.getProjection();

        let graticuleOk = false;
        if (graticule) {
          const before = window.__atlas.getGraticule();
          graticule.click();
          await sleep(60);
          const after = window.__atlas.getGraticule();
          graticule.click();
          await sleep(60);
          graticuleOk = after !== before && window.__atlas.getGraticule() === before;
        }
        const compassBtnEl = document.querySelector('[data-control="compass"]');
        let compassOk = false;
        if (compass && compassBtnEl) {
          const beforeHidden = compassBtnEl.hidden;
          compass.click();
          await sleep(30);
          const afterHidden = compassBtnEl.hidden;
          compass.click();
          await sleep(30);
          compassOk = afterHidden !== beforeHidden && compassBtnEl.hidden === beforeHidden;
        }
        const scaleEl = document.querySelector('.atlas-scale');
        const scaleOk = Boolean(
          scale &&
            scaleEl &&
            !scaleEl.hidden &&
            (document.querySelector('.atlas-scale-label')?.textContent || '').trim().length > 0
        );
        let styleOk = false;
        let styleTarget = '';
        const initialStyle = window.__atlas.getStyle();
        const targetStyleBtn = styleButtons.find((b) => b.dataset.styleId !== initialStyle);
        const backStyleBtn = styleButtons.find((b) => b.dataset.styleId === initialStyle);
        if (targetStyleBtn) {
          const readVars = () =>
            ['--atlas-bg', '--atlas-surface', '--atlas-accent', '--atlas-ink']
              .map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim())
              .join('|');
          const before = readVars();
          styleTarget = targetStyleBtn.dataset.styleId;
          targetStyleBtn.click();
          await sleep(80);
          styleOk =
            window.__atlas.getStyle() === styleTarget &&
            readVars() !== before &&
            document.documentElement.dataset.theme === styleTarget;
          if (backStyleBtn) backStyleBtn.click();
          await sleep(80);
          styleOk = styleOk && window.__atlas.getStyle() === initialStyle;
        }
        settingsBtn.click();
        await sleep(30);
        const closed = panel.hidden;
        const ok =
          opened &&
          closed &&
          projectionBtns.length === window.__atlas.getProjections().length &&
          styleButtons.length >= 2 &&
          afterProjection === targetProjection &&
          mapProjection === targetProjection &&
          restoredProjection === initialProjection &&
          graticuleOk &&
          compassOk &&
          scaleOk &&
          styleOk &&
          Boolean(coord);
        return {
          ok,
          opened,
          closed,
          projectionBtns: projectionBtns.length,
          styleButtons: styleButtons.length,
          initialProjection,
          targetProjection,
          afterProjection,
          mapProjection,
          restoredProjection,
          graticuleOk,
          compassOk,
          scaleOk,
          styleOk,
          styleTarget,
          coordToggle: Boolean(coord),
        };
      });
      add(`${label}: settings, projection, basemap, graticule & north arrow work`, settingsCheck.ok, JSON.stringify(settingsCheck));
      await page.waitForTimeout(240);
      if (spec.infoCard) {
        const genericCard = await page.evaluate(async () => {
          const api = window.__atlas;
          const card = api.doc.infoCard;
          const key = card.entries.find(row => row[card.matchField] != null)?.[card.matchField];
          if (key == null || !api.openInfoCard(String(key))) return false;
          const limit = performance.now() + 10000;
          while (card.detailsUrl && performance.now() < limit) await new Promise(resolve => setTimeout(resolve, 50));
          const ok = !card.detailsUrl && api.getOpenInfoCard() === key;
          api.closeInfoCard();
          return ok && api.getOpenInfoCard() === null;
        });
        add(`${label}: info card loads and closes`, genericCard);
      }
      if (spec.cityCard) {
        const probe = await page.evaluate(() => {
          const card = window.__atlas.doc.cityCard;
          const entries = Array.isArray(card?.entries) ? card.entries : [];
          const map = window.__atlas.map;
          const blockerSelector = '.atlas-title-card, .atlas-legend, .atlas-source-card, .atlas-map-controls, .atlas-city-card, .atlas-settings-panel';
          for (const entry of entries) {
            const lon = Number(entry.lon);
            const lat = Number(entry.lat);
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
            const p = map.project([lon, lat]);
            if (p.x < 14 || p.y < 14 || p.x > window.innerWidth - 14 || p.y > window.innerHeight - 14) continue;
            const top = document.elementFromPoint(p.x, p.y);
            if (!top || top.closest(blockerSelector)) continue;
            if (entry.aggregate) continue;
            return { name: entry.name, x: Math.round(p.x), y: Math.round(p.y) };
          }
          return null;
        });
        let cityOk = false;
        let cityDetail = { probe };
        if (probe) {
          await page.mouse.click(probe.x, probe.y);
          await page.waitForSelector('#atlas-city-card .atlas-city-stat', { timeout: 10000 });
          const opened = await page.evaluate(() => {
            const panel = document.getElementById('atlas-city-card');
            const card = window.__atlas.doc.cityCard || window.__atlas.doc.infoCard;
            return {
              open: Boolean(panel && !panel.hidden),
              title: document.querySelector('#atlas-city-card-title')?.textContent || '',
              active: window.__atlas.getOpenCityCard?.() || null,
              stats: document.querySelectorAll('.atlas-city-stat').length,
              barSegments: document.querySelectorAll('.atlas-city-sector-seg').length,
              expectedBar: card?.layout?.bar?.parts?.length || 0,
            };
          });
          if (opened.open) await page.click('[data-control="city-close"]');
          await page.waitForTimeout(120);
          const closed = await page.evaluate(() => Boolean(document.getElementById('atlas-city-card')?.hidden));
          cityOk = opened.open && opened.title === probe.name && opened.active === probe.name &&
            opened.stats >= 6 && (!opened.expectedBar || opened.barSegments === opened.expectedBar) && closed;
          cityDetail = { probe, opened, closed };
        }
        add(`${label}: city dossier card opens on city click and closes`, cityOk, JSON.stringify(cityDetail));
      }

      const shotPath = path.join(qaDir, `${spec.id}-${label}.png`);
      await page.screenshot({ path: shotPath, type: 'png', fullPage: false });
      const size = readPngSize(shotPath);
      add(
        `${label}: screenshot saved`,
        Boolean(size && size.width === viewport.width && size.height === viewport.height),
        JSON.stringify({ path: shotPath, size })
      );
      state.screenshot = shotPath;
      state.externalRequests = externalRequests;
      state.pageErrors = pageErrors;
      state.consoleErrors = consoleErrors;
      checks.push({
        name: `${label}: state`,
        pass: true,
        detail: JSON.stringify({
          specId: state.specId,
          layers: state.layers,
          externalRequests: state.externalRequests,
          pageErrors: state.pageErrors,
          consoleErrors: state.consoleErrors,
        }),
      });
      await context.close();
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.close();
  }

  const failed = checks.filter((check) => !check.pass);
  const report = {
    ok: failed.length === 0,
    specId: spec.id,
    viewports,
    checks,
    failed,
    generatedAt: new Date().toISOString(),
  };
  const reportPath = path.join(qaDir, `${spec.id}-qa-report.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return { ...report, reportPath, webDir: build.webDir };
}
