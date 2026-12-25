import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { buildSpec } from './build.mjs';
import { readPngSize, startStaticServer } from './serve.mjs';
import { readJsonFile } from '../spec/ajv.mjs';
import { REPO_ROOT } from '../paths.mjs';

const CHROME_ARGS = ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'];

async function waitForAtlas(page, timeout = 45000) {
  await page.waitForFunction(() => window.__atlas && window.__atlas.ready === true, null, { timeout });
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
          if (!done) reject(new Error('Map did not reach idle before export'));
        }, 15000);
        map.once('idle', () => {
          clearTimeout(timer);
          settle();
        });
      })
  );
}

/**
 * Render one spec's static web output to PNG using the same engine in headless Chrome.
 */
export async function exportSpec(specPath, opts = {}) {
  const spec = readJsonFile(specPath);
  const outRoot = opts.outRoot ? path.resolve(opts.outRoot) : path.join(REPO_ROOT, 'atlas-output');
  const build = opts.buildResult || (await buildSpec(specPath, opts));
  const pngCfg = spec.outputs?.png?.enabled ? spec.outputs.png : spec.outputs?.office?.enabled ? spec.outputs.office : null;
  if (!pngCfg) {
    throw new Error('spec has no enabled png or office output; add outputs.png.enabled=true');
  }
  const width = Number(opts.width || pngCfg.width || 1920);
  const height = Number(opts.height || pngCfg.height || 1080);
  const scale = Number(opts.deviceScaleFactor || pngCfg.deviceScaleFactor || 1);
  const filename = opts.filename || pngCfg.filename || `${spec.id}.png`;
  const exportDir = path.join(outRoot, spec.id, 'exports');
  fs.mkdirSync(exportDir, { recursive: true });
  const outputPath = path.isAbsolute(filename) ? filename : path.join(exportDir, filename);

  const server = await startStaticServer(build.webDir);
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL || 'chrome', headless: true, args: CHROME_ARGS });
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      reducedMotion: opts.reducedMotion || 'reduce',
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    await page.goto(`${server.url}/index.html`, { waitUntil: 'load' });
    await waitForAtlas(page);
    const collapseSource = opts.collapseSource !== false;
    const flowTime = opts.flowTime !== undefined && opts.flowTime !== null ? Number(opts.flowTime) : null;
    if (collapseSource || flowTime !== null) {
      await page.evaluate(
        ({ collapse, time }) => {
          if (collapse) window.__atlas?.setSourceExpanded?.(false);
          if (time !== null) window.__atlas?.setFlowTime?.(time);
          return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        },
        { collapse: collapseSource, time: flowTime }
      );
    }
    await page.screenshot({ path: outputPath, type: 'png', fullPage: false });
    await context.close();
    const size = readPngSize(outputPath);
    return {
      ok: true,
      specId: spec.id,
      webDir: build.webDir,
      outputPath,
      requested: { width, height, deviceScaleFactor: scale },
      pixelSize: size,
      pageErrors,
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.close();
  }
}
