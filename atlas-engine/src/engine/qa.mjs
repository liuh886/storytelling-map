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
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: CHROME_ARGS });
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
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            const map = window.__atlas && window.__atlas.map;
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              setTimeout(resolve, 200);
            };
            if (!map || typeof map.once !== 'function' || map.loaded()) {
              finish();
              return;
            }
            map.once('idle', finish);
            setTimeout(finish, 5000);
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
      const langCheck = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('.atlas-lang-btn'));
        const byLocale = Object.fromEntries(buttons.map((b) => [b.dataset.locale, b]));
        if (!byLocale.zh || !byLocale.en) {
          return { ok: false, reason: `missing zh/en buttons (${buttons.map((b) => b.dataset.locale).join(',')})` };
        }
        const initial = window.__atlas.getLocale();
        if (initial !== 'zh') byLocale.zh.click();
        const zhTitle = document.getElementById('atlas-title')?.textContent || '';
        byLocale.en.click();
        const enTitle = document.getElementById('atlas-title')?.textContent || '';
        const lang = document.documentElement.lang;
        const enOk = Boolean(enTitle) && enTitle !== zhTitle && lang === 'en';
        if (initial === 'zh') byLocale.zh.click();
        else byLocale.en.click();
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
      await page.waitForTimeout(180);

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
