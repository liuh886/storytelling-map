#!/usr/bin/env node
/*
 * Visual QA harness for the storytelling-map build.
 *
 * Drives the real UI in headless Chrome (no app instrumentation, no source
 * edits), captures a fixed matrix of screenshots, records page health, fps,
 * pixel samples and a machine-readable + human-readable report.
 *
 * Usage:
 *   node qa/shoot.mjs                 # dist/index.html via file://
 *   node qa/shoot.mjs --dev           # http://127.0.0.1:5173/ (server must run)
 *   node qa/shoot.mjs --url <url|path>
 *   node qa/shoot.mjs --samples qa/samples.json
 *
 * Exit code: 0 when every PASS/FAIL check passes, otherwise 1.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const QA_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(QA_DIR, '..');
const RUNS_DIR = path.join(QA_DIR, 'runs');
const DEFAULT_SAMPLES_PATH = path.join(QA_DIR, 'samples.json');

const SHOT_LABELS = ['全景', '远景', '中景', '近景', '特写'];
const CHAPTER_LABELS = ['十三副甲', '统一女真', '建后金', '七大恨', '萨尔浒', '尾声'];

const VIEWPORTS = [
  { width: 1600, height: 1000, label: '1600x1000' },
  { width: 1440, height: 900, label: '1440x900' },
  { width: 390, height: 844, label: '390x844' },
  { width: 844, height: 390, label: '844x390' },
];
const CHAPTER_VIEWPORT = { width: 1600, height: 1000 };

const FPS_DURATION_MS = 3000;
const MIN_FPS = 15;
const READY_TIMEOUT_MS = 45000;
const SETTLE_TIMEOUT_MS = 20000;
const NAV_TIMEOUT_MS = 60000;

/* Exactly the launch shape requested by the product brief. */
const LAUNCH_OPTIONS = {
  channel: 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
};

const DEFAULT_SAMPLES = [
  { name: 'center', x: 0.5, y: 0.5 },
  { name: 'upper-left', x: 0.15, y: 0.2 },
  { name: 'lower-right', x: 0.85, y: 0.8 },
  { name: 'sky-top', x: 0.5, y: 0.08 },
];

const USAGE = `Usage:
  node qa/shoot.mjs [--url <url|file-path>] [--dev] [--samples <path>] [--headed]

Options:
  --url <value>     http(s)://, file:/// or a local path to an HTML file.
                    Default: file:///<living-atlas>/dist/index.html
  --dev             Use http://127.0.0.1:5173/ (run "npm run dev" first).
  --samples <path>  Pixel-sample config. Default: qa/samples.json
  --headed          Show the browser window (debugging).
  -h, --help        Show this help.`;

/* ------------------------------------------------------------------ utils */

function formatRunId(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(
    date.getHours()
  )}${p(date.getMinutes())}${p(date.getSeconds())}-${p(date.getMilliseconds(), 3)}`;
}

function sanitizeName(value) {
  return String(value)
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mdCell(value, max = 400) {
  let text = String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text;
}

function oneLine(value, max = 240) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text;
}

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function addCheck(report, id, name, pass, detail = '', extra = {}) {
  const check = {
    id,
    name,
    status: pass ? 'PASS' : 'FAIL',
    detail: String(detail ?? ''),
    ...extra,
  };
  report.checks.push(check);
  if (!pass) {
    report.failures.push({ id, name, detail: check.detail });
  }
  return check;
}

function parseArgs(argv) {
  const opts = {
    url: null,
    dev: false,
    samples: DEFAULT_SAMPLES_PATH,
    headed: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dev') opts.dev = true;
    else if (arg === '--headed') opts.headed = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--url') {
      opts.url = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--url=')) opts.url = arg.slice('--url='.length);
    else if (arg === '--samples') {
      opts.samples = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--samples=')) opts.samples = arg.slice('--samples='.length);
    else throw new Error(`Unknown argument: ${arg}\n\n${USAGE}`);
  }
  return opts;
}

function resolveTarget(opts) {
  if (opts.url) {
    const raw = String(opts.url);
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      return { url: raw, mode: raw.startsWith('file:') ? 'file' : 'url', source: raw };
    }
    const abs = path.resolve(process.cwd(), raw);
    return { url: pathToFileURL(abs).href, mode: 'file', source: abs };
  }
  if (opts.dev) {
    return { url: 'http://127.0.0.1:5173/', mode: 'dev', source: 'http://127.0.0.1:5173/' };
  }
  const distPath = path.join(ROOT, 'dist', 'index.html');
  return {
    url: pathToFileURL(distPath).href,
    mode: 'dist',
    source: distPath,
    distPath,
  };
}

function isAllowedUrl(raw) {
  try {
    const url = new URL(raw);
    if (['file:', 'data:', 'blob:', 'about:'].includes(url.protocol)) return true;
    if (['http:', 'https:'].includes(url.protocol)) {
      return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
    }
    return false;
  } catch {
    return false;
  }
}

function loadSamples(samplesPath, report) {
  const abs = path.resolve(process.cwd(), samplesPath);
  let raw = null;
  let error = null;
  try {
    raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    error = err.message;
  }

  if (error) {
    addCheck(
      report,
      'samples-config',
      'Pixel sample config loaded',
      false,
      `${abs}: ${error}. Falling back to built-in 4-point config.`
    );
    return { path: abs, samples: DEFAULT_SAMPLES.slice(), usedFallback: true };
  }

  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.samples) ? raw.samples : null;
  if (!list) {
    addCheck(
      report,
      'samples-config',
      'Pixel sample config loaded',
      false,
      `${abs}: expected an array or { "samples": [...] }. Falling back to built-in config.`
    );
    return { path: abs, samples: DEFAULT_SAMPLES.slice(), usedFallback: true };
  }

  const valid = [];
  const seen = new Set();
  const rejected = [];
  for (const [index, item] of list.entries()) {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    const x = Number(item?.x);
    const y = Number(item?.y);
    if (!name) rejected.push(`#${index}: missing name`);
    else if (!Number.isFinite(x) || x < 0 || x > 1) rejected.push(`${name}: x must be 0..1`);
    else if (!Number.isFinite(y) || y < 0 || y > 1) rejected.push(`${name}: y must be 0..1`);
    else if (seen.has(name)) rejected.push(`${name}: duplicate name`);
    else {
      seen.add(name);
      valid.push({ name, x, y });
    }
  }

  if (valid.length === 0) {
    addCheck(
      report,
      'samples-config',
      'Pixel sample config loaded',
      false,
      `${abs}: no valid samples (${rejected.join('; ')}). Falling back to built-in config.`
    );
    return { path: abs, samples: DEFAULT_SAMPLES.slice(), usedFallback: true };
  }

  addCheck(
    report,
    'samples-config',
    'Pixel sample config loaded',
    rejected.length === 0,
    `${valid.length} sample(s) from ${path.relative(ROOT, abs) || abs}${
      rejected.length ? `; rejected: ${rejected.join('; ')}` : ''
    }`
  );
  return { path: abs, samples: valid, usedFallback: false };
}

/* --------------------------------------------------------------- browser */

function attachDiagnostics(page, diag) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    diag.consoleErrors.push({ text: oneLine(msg.text(), 1200), location: msg.location() });
  });
  page.on('pageerror', (err) => {
    diag.pageErrors.push({ message: oneLine(err?.message ?? err, 1200), stack: String(err?.stack ?? '') });
  });
  page.on('requestfailed', (request) => {
    diag.requestFailures.push({
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      errorText: request.failure()?.errorText ?? '',
    });
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      diag.httpErrors.push({
        url: response.url(),
        status: response.status(),
        statusText: response.statusText(),
      });
    }
  });
  page.on('crash', () => diag.crashes.push({ at: new Date().toISOString() }));
}

async function wakeHud(page, viewport) {
  const x = Math.max(1, Math.floor(viewport.width / 2));
  const y = Math.max(1, Math.floor(viewport.height / 2));
  try {
    await page.mouse.move(x, y, { steps: 2 });
  } catch {
    /* page may be gone; screenshot will surface the real failure */
  }
  await page.waitForTimeout(120);
}

async function waitForSettle(page) {
  await page.waitForFunction(
    () => {
      const atlas = window.__atlas;
      if (!atlas || !atlas.ready) return false;
      let state;
      try {
        state = atlas.getState();
      } catch {
        return false;
      }
      const hud = document.getElementById('hud');
      return Boolean(!state.transitioning && hud && !hud.classList.contains('is-transitioning'));
    },
    null,
    { timeout: SETTLE_TIMEOUT_MS, polling: 100 }
  );
  // HUD clears .is-transitioning 300ms after the camera flight ends.
  await page.waitForTimeout(380);
}

async function resolveControl(page, selector, name, textSelector) {
  return page.evaluate(
    ({ selector, name, textSelector }) => {
      const elements = Array.from(document.querySelectorAll(selector));
      const rows = elements.map((element, index) => {
        const textElement = textSelector ? element.querySelector(textSelector) : null;
        const visible = textElement
          ? getComputedStyle(textElement).display !== 'none' && textElement.getClientRects().length > 0
          : true;
        const text = (textElement ? textElement.innerText : element.innerText || '').trim();
        const aria = element.getAttribute('aria-label') || '';
        return { index, text, aria, visible };
      });

      let hit = rows.find((row) => row.visible && row.text === name);
      let method = 'visible-text';
      if (!hit) {
        hit = rows.find((row) => row.aria === name);
        method = 'aria-label';
      }
      if (!hit) {
        hit = rows.find((row) => row.visible && row.text.includes(name));
        method = 'visible-text-contains';
      }
      if (!hit) {
        hit = rows.find((row) => row.aria.includes(name));
        method = 'aria-label-contains';
      }
      if (!hit) {
        return {
          index: -1,
          count: elements.length,
          method: null,
          candidates: rows.map((row) => row.text || row.aria),
        };
      }
      return {
        index: hit.index,
        count: elements.length,
        method,
        candidates: rows.map((row) => row.text || row.aria),
      };
    },
    { selector, name, textSelector }
  );
}

async function clickIndex(page, selector, index, viewport) {
  await wakeHud(page, viewport);
  const locator = page.locator(selector).nth(index);
  try {
    await locator.click({ timeout: 8000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: oneLine(err?.message ?? err, 600) };
  }
}

/* ---------------------------------------------------------- pixel helpers */

function frameStats(png) {
  const colors = new Set();
  const stepX = Math.max(1, Math.floor(png.width / 120));
  const stepY = Math.max(1, Math.floor(png.height / 80));
  let samples = 0;
  let brightness = 0;
  for (let y = 0; y < png.height; y += stepY) {
    for (let x = 0; x < png.width; x += stepX) {
      const i = (y * png.width + x) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      colors.add((r << 16) | (g << 8) | b);
      brightness += (r + g + b) / 3;
      samples += 1;
    }
  }
  return {
    uniqueColors: colors.size,
    sampledPoints: samples,
    meanBrightness: samples ? Number((brightness / samples).toFixed(1)) : 0,
  };
}

function samplePixels(png, samples) {
  return samples.map((sample) => {
    const x = Math.min(png.width - 1, Math.max(0, Math.round(sample.x * (png.width - 1))));
    const y = Math.min(png.height - 1, Math.max(0, Math.round(sample.y * (png.height - 1))));
    const i = (y * png.width + x) * 4;
    const r = png.data[i];
    const g = png.data[i + 1];
    const b = png.data[i + 2];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    return { name: sample.name, nx: sample.x, ny: sample.y, x, y, hex, rgb: [r, g, b] };
  });
}

/* ------------------------------------------------------------- capturing */

async function takeScreenshot(page, viewport, kind, label, index, report) {
  const viewportLabel = `${viewport.width}x${viewport.height}`;
  const prefix = kind === 'chapter' ? `chapter-${String(index + 1).padStart(2, '0')}` : 'shot';
  const fileName = `${prefix}-${sanitizeName(label)}-${viewportLabel}.png`;
  const filePath = path.join(report.meta.runDir, fileName);

  await wakeHud(page, viewport);
  await page.waitForTimeout(120);

  let buffer;
  try {
    buffer = await page.screenshot({ type: 'png' });
  } catch (err) {
    return { ok: false, fileName, filePath, error: oneLine(err?.message ?? err, 600) };
  }
  fs.writeFileSync(filePath, buffer);

  let png;
  try {
    png = PNG.sync.read(buffer);
  } catch (err) {
    return {
      ok: false,
      fileName,
      filePath,
      error: `PNG decode failed: ${oneLine(err?.message ?? err, 300)}`,
    };
  }

  const stats = frameStats(png);
  const sampled = samplePixels(png, report.sampleConfig.samples);
  const entry = {
    kind,
    index,
    label,
    viewport: viewportLabel,
    width: png.width,
    height: png.height,
    bytes: buffer.length,
    file: fileName,
    uniqueColors: stats.uniqueColors,
    meanBrightness: stats.meanBrightness,
    samples: sampled,
    ok: stats.uniqueColors >= 8,
  };
  if (!entry.ok) entry.error = `Blank-looking frame: only ${stats.uniqueColors} sampled colors`;
  return { ok: entry.ok, entry, fileName, filePath, png, stats };
}

async function captureShots(page, viewport, report) {
  const vp = `${viewport.width}x${viewport.height}`;
  for (let index = 0; index < SHOT_LABELS.length; index += 1) {
    const label = SHOT_LABELS[index];
    const checkId = `shot-${sanitizeName(label)}-${vp}`;
    const control = await resolveControl(page, '#shots button', label, '.shot-label');
    if (control.index < 0) {
      addCheck(
        report,
        checkId,
        `Shot control "${label}" (${vp})`,
        false,
        `Control missing or unreadable. Found ${control.count} shot button(s); candidates: ${JSON.stringify(
          control.candidates
        )}`
      );
      continue;
    }

    const click = await clickIndex(page, '#shots button', control.index, viewport);
    if (!click.ok) {
      addCheck(report, checkId, `Shot control "${label}" (${vp})`, false, `Click failed: ${click.error}`);
      continue;
    }

    try {
      await waitForSettle(page);
    } catch (err) {
      addCheck(
        report,
        checkId,
        `Shot control "${label}" (${vp})`,
        false,
        `Transition did not settle: ${oneLine(err?.message ?? err, 400)}`
      );
      continue;
    }

    const active = await page.evaluate(
      (i) => document.querySelectorAll('#shots button')[i]?.getAttribute('aria-pressed') === 'true',
      control.index
    );

    let fps = null;
    if (label === '全景') {
      fps = await measureFps(page);
      report.fps.push({ viewport: vp, shot: label, ...fps });
      addCheck(
        report,
        `fps-${vp}`,
        `fps measured over ${FPS_DURATION_MS / 1000}s at 全景 (${vp})`,
        !fps.timedOut && fps.fps >= MIN_FPS,
        `${fps.fps.toFixed(1)} fps, ${fps.frames} frames / ${fps.elapsedMs} ms (min ${MIN_FPS} fps)${
          fps.timedOut ? '; rAF stalled' : ''
        }`
      );
      await wakeHud(page, viewport);
    }

    const shot = await takeScreenshot(page, viewport, 'shot', label, index, report);
    if (!shot.ok) {
      addCheck(report, checkId, `Shot control "${label}" (${vp})`, false, shot.error);
      continue;
    }

    const entry = shot.entry;
    entry.clickedBy = control.method;
    entry.active = active;
    entry.fps = fps ? Number(fps.fps.toFixed(2)) : null;
    report.screenshots.push(entry);
    addCheck(
      report,
      checkId,
      `Shot control "${label}" (${vp})`,
      entry.ok && active,
      `${entry.file} ${entry.width}x${entry.height}, ${entry.uniqueColors} unique colors, ` +
        `${entry.bytes} bytes; clicked by ${control.method}; aria-pressed=${active}`
    );
  }
}

async function captureChapters(page, viewport, report) {
  const vp = `${viewport.width}x${viewport.height}`;
  const selector = '#timeline-track .tl-seg';
  for (let index = 0; index < CHAPTER_LABELS.length; index += 1) {
    const label = CHAPTER_LABELS[index];
    const checkId = `chapter-${String(index + 1).padStart(2, '0')}-${sanitizeName(label)}-${vp}`;
    const control = await resolveControl(page, selector, label, '.tl-name');
    if (control.index < 0) {
      addCheck(
        report,
        checkId,
        `Chapter control "${label}" (${vp})`,
        false,
        `Control missing or unreadable. Found ${control.count} timeline segment(s); candidates: ${JSON.stringify(
          control.candidates
        )}`
      );
      continue;
    }

    const click = await clickIndex(page, selector, control.index, viewport);
    if (!click.ok) {
      addCheck(report, checkId, `Chapter control "${label}" (${vp})`, false, `Click failed: ${click.error}`);
      continue;
    }

    try {
      await waitForSettle(page);
    } catch (err) {
      addCheck(
        report,
        checkId,
        `Chapter control "${label}" (${vp})`,
        false,
        `Transition did not settle: ${oneLine(err?.message ?? err, 400)}`
      );
      continue;
    }

    const state = await page.evaluate((i) => {
      const buttons = document.querySelectorAll('#timeline-track .tl-seg');
      const active = buttons[i]?.getAttribute('aria-current') === 'true';
      return { active, title: document.title };
    }, control.index);

    const shot = await takeScreenshot(page, viewport, 'chapter', label, index, report);
    if (!shot.ok) {
      addCheck(report, checkId, `Chapter control "${label}" (${vp})`, false, shot.error);
      continue;
    }

    const entry = shot.entry;
    entry.clickedBy = control.method;
    entry.active = state.active;
    entry.documentTitle = state.title;
    report.screenshots.push(entry);
    addCheck(
      report,
      checkId,
      `Chapter control "${label}" (${vp})`,
      entry.ok && state.active,
      `${entry.file} ${entry.width}x${entry.height}, ${entry.uniqueColors} unique colors, ` +
        `${entry.bytes} bytes; clicked by ${control.method}; aria-current=${state.active}; title="${state.title}"`
    );
  }
}

async function measureFps(page) {
  return page.evaluate(
    (durationMs) =>
      new Promise((resolve) => {
        let frames = 0;
        let done = false;
        const start = performance.now();
        const finish = (timedOut) => {
          if (done) return;
          done = true;
          const elapsed = performance.now() - start;
          resolve({
            frames,
            elapsedMs: Math.round(elapsed),
            fps: frames / Math.max(elapsed / 1000, 0.001),
            timedOut,
          });
        };
        const tick = (now) => {
          if (done) return;
          frames += 1;
          if (now - start >= durationMs) finish(false);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        setTimeout(() => finish(true), durationMs + 2000);
      }),
    FPS_DURATION_MS
  );
}

/* ---------------------------------------------------------- page capture */

async function captureViewport(browser, viewport, target, report) {
  const vp = viewport.label;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
  });

  const diag = {
    viewport: { width: viewport.width, height: viewport.height, label: vp },
    consoleErrors: [],
    pageErrors: [],
    requestFailures: [],
    httpErrors: [],
    blockedExternal: [],
    crashes: [],
    navigationError: null,
    ready: false,
    canvas: null,
    scroll: null,
  };
  report.pageLoads.push(diag);

  await context.route('**/*', async (route) => {
    const raw = route.request().url();
    if (isAllowedUrl(raw)) {
      try {
        await route.continue();
      } catch {
        /* navigation may have superseded the request */
      }
      return;
    }
    diag.blockedExternal.push({ url: raw, resourceType: route.request().resourceType() });
    try {
      await route.abort('blockedbyclient');
    } catch {
      /* already handled */
    }
  });

  const page = await context.newPage();
  attachDiagnostics(page, diag);

  try {
    try {
      await page.goto(target.url, { waitUntil: 'load', timeout: NAV_TIMEOUT_MS });
      addCheck(report, `navigated-${vp}`, `Page navigated (${vp})`, true, target.url);
    } catch (err) {
      diag.navigationError = oneLine(err?.message ?? err, 800);
      addCheck(report, `navigated-${vp}`, `Page navigated (${vp})`, false, diag.navigationError);
    }

    if (!diag.navigationError) {
      try {
        await page.waitForFunction(() => Boolean(window.__atlas && window.__atlas.ready), null, {
          timeout: READY_TIMEOUT_MS,
          polling: 100,
        });
        await page.waitForFunction(
          () => {
            try {
              return !window.__atlas.getState().transitioning;
            } catch {
              return false;
            }
          },
          null,
          { timeout: SETTLE_TIMEOUT_MS, polling: 100 }
        );
        // Required by the brief when no readiness signal exists; kept here as
        // an extra settle window for textures, fonts and the opening flight.
        await page.waitForTimeout(1500);
        diag.ready = true;
        addCheck(
          report,
          `ready-${vp}`,
          `Canvas ready and opening flight settled (${vp})`,
          true,
          'window.__atlas.ready === true; no transition; +1500 ms settle'
        );
      } catch (err) {
        addCheck(
          report,
          `ready-${vp}`,
          `Canvas ready and opening flight settled (${vp})`,
          false,
          oneLine(err?.message ?? err, 600)
        );
      }
    }

    if (diag.ready) {
      const layout = await page.evaluate(() => {
        const canvas = document.getElementById('stage');
        const rect = canvas.getBoundingClientRect();
        const doc = document.documentElement;
        const body = document.body;
        return {
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          scrollWidth: Math.max(doc.scrollWidth, body.scrollWidth),
          scrollHeight: Math.max(doc.scrollHeight, body.scrollHeight),
          clientWidth: doc.clientWidth,
          clientHeight: doc.clientHeight,
          hudClass: document.getElementById('hud')?.className ?? '',
        };
      });
      diag.canvas = layout;
      const fullViewport =
        Math.abs(layout.rect.x) <= 1 &&
        Math.abs(layout.rect.y) <= 1 &&
        Math.abs(layout.rect.width - layout.innerWidth) <= 1 &&
        Math.abs(layout.rect.height - layout.innerHeight) <= 1;
      const noScroll =
        layout.scrollWidth <= layout.clientWidth + 1 &&
        layout.scrollHeight <= layout.clientHeight + 1 &&
        layout.scrollX === 0 &&
        layout.scrollY === 0;
      diag.scroll = { scrollWidth: layout.scrollWidth, scrollHeight: layout.scrollHeight };
      addCheck(
        report,
        `canvas-full-viewport-${vp}`,
        `Canvas fills the viewport (${vp})`,
        fullViewport,
        `rect ${Math.round(layout.rect.width)}x${Math.round(layout.rect.height)} at ` +
          `(${Math.round(layout.rect.x)},${Math.round(layout.rect.y)}); window ${layout.innerWidth}x${layout.innerHeight}`
      );
      addCheck(
        report,
        `no-page-scroll-${vp}`,
        `No page scroll (${vp})`,
        noScroll,
        `scroll ${layout.scrollWidth}x${layout.scrollHeight} vs client ${layout.clientWidth}x${layout.clientHeight}; ` +
          `scrollX=${layout.scrollX}, scrollY=${layout.scrollY}`
      );

      await captureShots(page, viewport, report);
      if (viewport.width === CHAPTER_VIEWPORT.width && viewport.height === CHAPTER_VIEWPORT.height) {
        await captureChapters(page, viewport, report);
      }
    } else {
      const diagnosticPath = path.join(report.meta.runDir, `viewport-${vp}-not-ready.png`);
      try {
        await page.screenshot({ path: diagnosticPath });
        diag.failureScreenshot = path.basename(diagnosticPath);
      } catch {
        /* nothing else to do */
      }
    }
  } finally {
    /* diagnostics checks are recorded even when the page failed early */
    const arrays = [
      ['console-errors', 'Console errors', diag.consoleErrors, (e) => e.text],
      ['page-errors', 'Uncaught page errors', diag.pageErrors, (e) => e.message],
      ['failed-requests', 'Failed network requests', diag.requestFailures, (e) => `${e.errorText} ${e.url}`],
      ['http-4xx-5xx', 'No HTTP >= 400 responses', diag.httpErrors, (e) => `${e.status} ${e.url}`],
      ['external-requests', 'No external (non-localhost) requests', diag.blockedExternal, (e) => e.url],
      ['page-crashes', 'No renderer crashes', diag.crashes, (e) => e.at],
    ];
    for (const [suffix, name, list, format] of arrays) {
      addCheck(
        report,
        `${suffix}-${vp}`,
        `${name} (${vp})`,
        list.length === 0,
        list.length === 0 ? '0' : list.slice(0, 8).map(format).join(' | ')
      );
    }
    try {
      await context.close();
    } catch {
      /* ignore */
    }
  }
}

/* ------------------------------------------------------------ artifacts */

function groupEntries(entries, predicate) {
  return entries.filter(predicate);
}

function cardHtml(entry, expectedLabel) {
  if (!entry) {
    return `<figure class="card missing">
      <div class="missing-box">MISSING</div>
      <figcaption><strong>${escapeHtml(expectedLabel)}</strong><span>No screenshot (control missing or capture failed)</span></figcaption>
    </figure>`;
  }
  const href = encodeURI(entry.file);
  const center = entry.samples?.find((s) => s.name === 'center');
  return `<figure class="card ${entry.ok === false ? 'bad' : ''}">
    <a href="${href}" target="_blank" rel="noopener"><img src="${href}" alt="${escapeHtml(
      `${entry.label} ${entry.viewport}`
    )}" width="${entry.width}" height="${entry.height}"></a>
    <figcaption>
      <strong>${escapeHtml(entry.label)}</strong>
      <span>${escapeHtml(entry.file)}</span>
      <span class="meta">${entry.width}×${entry.height} · ${Math.round(entry.bytes / 1024)} KiB${
        center ? ` · center ${center.hex}` : ''
      }${entry.clickedBy ? ` · via ${escapeHtml(entry.clickedBy)}` : ''}</span>
    </figcaption>
  </figure>`;
}

function writeContactSheet(report) {
  const entries = report.screenshots;
  const viewportSections = VIEWPORTS.map((viewport) => {
    const vp = viewport.label;
    const cards = SHOT_LABELS.map((label) => {
      const entry = entries.find((e) => e.kind === 'shot' && e.viewport === vp && e.label === label);
      return cardHtml(entry, `${label} (${vp})`);
    }).join('\n');
    return `<section class="group">
      <h2>Viewport ${viewport.width} × ${viewport.height}</h2>
      <div class="grid">${cards}</div>
    </section>`;
  }).join('\n');

  const chapterCards = CHAPTER_LABELS.map((label, index) => {
    const entry = entries.find((e) => e.kind === 'chapter' && e.label === label);
    return cardHtml(entry, `Chapter ${index + 1}: ${label}`);
  }).join('\n');

  const fpsRows = report.fps
    .map(
      (f) =>
        `<li><strong>${escapeHtml(f.viewport)}</strong> · ${f.fps.toFixed(1)} fps · ${f.frames} frames / ${
          f.elapsedMs
        } ms</li>`
    )
    .join('\n');

  const summary = report.summary || { pass: 0, fail: 0 };
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QA contact sheet · ${escapeHtml(report.meta.runId)}</title>
<style>
  :root {
    --paper: #f3efe6; --paper-high: #fbf8f1; --ink: #2b2417;
    --muted: #6f6450; --line: #d8cdb2; --gold: #a5761a;
    --pass: #3f6a4c; --fail: #a33327;
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 32px 48px; background: var(--paper); color: var(--ink);
    font-family: "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif; }
  header { max-width: 1500px; margin: 0 auto 24px; border-bottom: 1px solid var(--line); padding-bottom: 16px; }
  h1 { margin: 0 0 8px; font-family: serif; font-size: 28px; letter-spacing: .04em; }
  h2 { margin: 0 0 14px; font-family: serif; font-size: 19px; letter-spacing: .04em;
    border-left: 3px solid var(--gold); padding-left: 10px; }
  .meta { color: var(--muted); font-size: 12px; line-height: 1.7; word-break: break-all; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0; padding: 0; list-style: none; }
  .chips li { border: 1px solid var(--line); background: var(--paper-high); padding: 4px 10px;
    font-size: 12px; color: var(--muted); }
  .pass { color: var(--pass); font-weight: 700; }
  .fail { color: var(--fail); font-weight: 700; }
  main { max-width: 1500px; margin: 0 auto; }
  .group { margin: 30px 0 38px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 18px; }
  .card { margin: 0; background: var(--paper-high); border: 1px solid var(--line);
    display: flex; flex-direction: column; min-width: 0; }
  .card.bad { border-color: var(--fail); }
  .card.missing { border-style: dashed; }
  .card a { display: flex; align-items: center; justify-content: center; background: #eae2cf;
    min-height: 120px; padding: 6px; }
  .card img { display: block; max-width: 100%; max-height: 420px; width: auto; height: auto; }
  .missing-box { display: flex; align-items: center; justify-content: center; min-height: 180px;
    color: var(--fail); font-size: 13px; letter-spacing: .12em; background: #eae2cf; }
  figcaption { display: flex; flex-direction: column; gap: 3px; padding: 9px 11px 11px;
    font-size: 12px; min-width: 0; }
  figcaption strong { font-family: serif; font-size: 15px; }
  figcaption span { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  figcaption .meta { font-size: 11px; }
  footer { max-width: 1500px; margin: 20px auto 0; padding-top: 14px; border-top: 1px solid var(--line);
    color: var(--muted); font-size: 11px; }
</style>
</head>
<body>
<header>
  <h1>Visual QA contact sheet</h1>
  <div class="meta">Run <strong>${escapeHtml(report.meta.runId)}</strong> · ${escapeHtml(
    report.meta.timestamp
  )}<br>Target <strong>${escapeHtml(report.meta.targetUrl)}</strong> (${escapeHtml(
    report.meta.mode
  )})</div>
  <ul class="chips">
    <li class="${summary.fail === 0 ? 'pass' : 'fail'}">${
      summary.fail === 0 ? 'PASS' : 'FAIL'
    } · ${summary.pass} passed / ${summary.fail} failed</li>
    <li>${entries.length} screenshots</li>
    ${fpsRows}
  </ul>
</header>
<main>
${viewportSections}
<section class="group">
  <h2>Chapters · ${CHAPTER_VIEWPORT.width} × ${CHAPTER_VIEWPORT.height}</h2>
  <div class="grid">${chapterCards}</div>
</section>
</main>
<footer>Self-contained contact sheet. Images are relative files in this run directory; open directly from file://.
Generated by qa/shoot.mjs.</footer>
</body>
</html>
`;

  const contactPath = path.join(report.meta.runDir, 'contact-sheet.html');
  fs.writeFileSync(contactPath, html);
  report.artifacts.contactSheetHtml = contactPath;
  return contactPath;
}

async function renderContactSheet(browser, contactPath, report) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(oneLine(err?.message ?? err, 400)));
    await page.goto(pathToFileURL(contactPath).href, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete), null, {
      timeout: 30000,
      polling: 100,
    });
    const imageState = await page.evaluate(() =>
      Array.from(document.images).map((img) => ({
        src: img.getAttribute('src'),
        ok: img.complete && img.naturalWidth > 0,
      }))
    );
    await page.waitForTimeout(400);
    const screenshotPath = path.join(report.meta.runDir, 'contact-sheet.png');
    const buffer = await page.screenshot({ path: screenshotPath, fullPage: true, type: 'png' });
    const broken = imageState.filter((img) => !img.ok);
    report.artifacts.contactSheetPng = screenshotPath;
    addCheck(
      report,
      'contact-sheet-render',
      'Contact sheet renders from file:// with all images',
      broken.length === 0 && pageErrors.length === 0 && buffer.length > 0,
      `${screenshotPath} (${Math.round(buffer.length / 1024)} KiB); ${
        imageState.length
      } images, ${broken.length} broken${pageErrors.length ? `; page errors: ${pageErrors.join(' | ')}` : ''}`
    );
    return screenshotPath;
  } finally {
    await context.close().catch(() => {});
  }
}

function buildReportMarkdown(report) {
  const lines = [];
  const summary = report.summary || { pass: 0, fail: 0, total: 0, result: 'FAIL' };
  lines.push(`# Visual QA report — ${report.meta.runId}`);
  lines.push('');
  lines.push(`- **Result:** **${summary.result}** (${summary.pass} passed, ${summary.fail} failed)`);
  lines.push(`- **Target:** ${report.meta.targetUrl}`);
  lines.push(`- **Mode:** ${report.meta.mode}`);
  lines.push(`- **Timestamp:** ${report.meta.timestamp}`);
  lines.push(`- **Run directory:** ${report.meta.runDir}`);
  lines.push(`- **Browser:** ${report.meta.browserVersion || 'not launched'}`);
  lines.push(`- **Playwright-core:** ${report.meta.playwrightVersion}`);
  lines.push(
    `- **Matrix:** ${SHOT_LABELS.length} shots × ${VIEWPORTS.length} viewports + ${CHAPTER_LABELS.length} chapters at ${CHAPTER_VIEWPORT.width}x${CHAPTER_VIEWPORT.height} = ${report.meta.expectedImages} images`
  );
  lines.push(`- **Captured:** ${report.screenshots.length} image(s)`);
  if (report.meta.fatal) lines.push(`- **Fatal:** ${oneLine(report.meta.fatal, 500)}`);
  lines.push('');

  lines.push('## Checks');
  lines.push('');
  lines.push('| # | Check | Status | Detail |');
  lines.push('| --- | --- | --- | --- |');
  report.checks.forEach((check, index) => {
    lines.push(
      `| ${index + 1} | ${mdCell(check.name)} | **${check.status}** | ${mdCell(check.detail)} |`
    );
  });
  lines.push('');

  lines.push('## Page loads');
  lines.push('');
  for (const load of report.pageLoads) {
    lines.push(
      `### ${load.viewport.width} × ${load.viewport.height} (${load.viewport.label})`
    );
    lines.push('');
    lines.push(`- Ready: ${load.ready ? 'yes' : 'no'}`);
    if (load.navigationError) lines.push(`- Navigation error: ${load.navigationError}`);
    lines.push(`- Console errors: ${load.consoleErrors.length}`);
    load.consoleErrors.slice(0, 10).forEach((e) => lines.push(`  - ${oneLine(e.text)}`));
    lines.push(`- Page errors: ${load.pageErrors.length}`);
    load.pageErrors.slice(0, 10).forEach((e) => lines.push(`  - ${oneLine(e.message)}`));
    lines.push(`- Failed requests: ${load.requestFailures.length}`);
    load.requestFailures
      .slice(0, 10)
      .forEach((e) => lines.push(`  - ${e.errorText} — ${oneLine(e.url)}`));
    lines.push(`- HTTP >= 400: ${load.httpErrors.length}`);
    load.httpErrors.slice(0, 10).forEach((e) => lines.push(`  - ${e.status} ${oneLine(e.url)}`));
    lines.push(`- Blocked external requests: ${load.blockedExternal.length}`);
    load.blockedExternal.slice(0, 10).forEach((e) => lines.push(`  - ${oneLine(e.url)}`));
    lines.push(`- Renderer crashes: ${load.crashes.length}`);
    if (load.canvas) {
      lines.push(
        `- Canvas: ${Math.round(load.canvas.rect.width)}x${Math.round(
          load.canvas.rect.height
        )} at (${Math.round(load.canvas.rect.x)},${Math.round(load.canvas.rect.y)}); window ${
          load.canvas.innerWidth
        }x${load.canvas.innerHeight}`
      );
      lines.push(
        `- Scroll: ${load.scroll?.scrollWidth}x${load.scroll?.scrollHeight} vs client ${load.canvas.clientWidth}x${load.canvas.clientHeight}; scrollX=${load.canvas.scrollX}, scrollY=${load.canvas.scrollY}`
      );
    }
    lines.push('');
  }

  lines.push('## FPS (3 s at 全景)');
  lines.push('');
  lines.push('| Viewport | FPS | Frames | Elapsed | Min accepted |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const f of report.fps) {
    lines.push(
      `| ${f.viewport} | ${f.fps.toFixed(1)} | ${f.frames} | ${f.elapsedMs} ms | ${MIN_FPS} |`
    );
  }
  if (!report.fps.length) lines.push('| — | — | — | — | — |');
  lines.push('');

  const sampleNames = (report.sampleConfig?.samples || []).map((s) => s.name);
  lines.push('## Screenshots');
  lines.push('');
  lines.push('| Kind | Label | Viewport | File | Size | Unique colours | Clicked by |');
  lines.push('| --- | --- | --- | --- | --- | ---: | --- |');
  for (const shot of report.screenshots) {
    lines.push(
      `| ${shot.kind} | ${mdCell(shot.label)} | ${shot.viewport} | ${mdCell(shot.file)} | ${shot.width}x${
        shot.height
      } | ${shot.uniqueColors} | ${shot.clickedBy || '—'} |`
    );
  }
  if (!report.screenshots.length) lines.push('| — | — | — | — | — | — | — |');
  lines.push('');

  lines.push('## Pixel samples (sRGB hex, normalized 0–1 coords)');
  lines.push('');
  lines.push(`Sample config: ${report.sampleConfig?.path || '—'}`);
  lines.push('');
  lines.push(`| Screenshot | ${sampleNames.join(' | ') || '—'}`);
  lines.push(`| --- | ${sampleNames.map(() => '---').join(' | ') || '---'}`);
  for (const shot of report.screenshots) {
    const byName = new Map((shot.samples || []).map((s) => [s.name, s.hex]));
    lines.push(
      `| ${mdCell(shot.file)} | ${sampleNames.map((name) => byName.get(name) || '—').join(' | ') || '—'}`
    );
  }
  lines.push('');

  lines.push('## Failures');
  lines.push('');
  if (!report.failures.length) lines.push('None.');
  else {
    for (const failure of report.failures) {
      lines.push(`- **${failure.id}** — ${failure.name}: ${oneLine(failure.detail, 1000)}`);
    }
  }
  lines.push('');

  lines.push('## Artifacts');
  lines.push('');
  lines.push(`- Report JSON: ${path.join(report.meta.runDir, 'report.json')}`);
  lines.push(`- Report Markdown: ${path.join(report.meta.runDir, 'report.md')}`);
  if (report.artifacts.contactSheetHtml) {
    lines.push(`- Contact sheet: ${report.artifacts.contactSheetHtml}`);
  }
  if (report.artifacts.contactSheetPng) {
    lines.push(`- Contact sheet screenshot: ${report.artifacts.contactSheetPng}`);
  }
  lines.push(`- Screenshots: ${report.meta.runDir}/*.png`);
  lines.push('');
  lines.push('> The harness never modifies the app. Controls are clicked through the real UI;');
  lines.push('> pixel samples are decoded from screenshots, not exposed by the app.');
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function writeReports(report) {
  const runDir = report.meta.runDir;
  fs.writeFileSync(path.join(runDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(runDir, 'report.md'), buildReportMarkdown(report));
}

/* ------------------------------------------------------------------ main */

async function main() {
  const startedAt = new Date();
  const runId = formatRunId(startedAt);
  const runDir = path.join(RUNS_DIR, runId);
  fs.mkdirSync(runDir, { recursive: true });

  const report = {
    meta: {
      runId,
      timestamp: startedAt.toISOString(),
      runDir,
      targetUrl: null,
      mode: null,
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      playwrightVersion: null,
      browserVersion: null,
      viewports: VIEWPORTS,
      shots: SHOT_LABELS,
      chapters: CHAPTER_LABELS,
      chapterViewport: CHAPTER_VIEWPORT,
      fpsDurationMs: FPS_DURATION_MS,
      minFps: MIN_FPS,
      expectedImages: VIEWPORTS.length * SHOT_LABELS.length + CHAPTER_LABELS.length,
      fatal: null,
    },
    sampleConfig: null,
    checks: [],
    failures: [],
    pageLoads: [],
    fps: [],
    screenshots: [],
    summary: null,
    artifacts: {},
  };

  const pkg = safeReadJson(path.join(QA_DIR, 'node_modules', 'playwright-core', 'package.json'));
  report.meta.playwrightVersion = pkg?.version ?? 'unknown';

  let browser = null;
  let contactPath = null;
  let exitCode = 1;

  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(USAGE);
      process.exitCode = 0;
      return;
    }

    const target = resolveTarget(opts);
    report.meta.targetUrl = target.url;
    report.meta.mode = target.mode;
    report.meta.targetSource = target.source;

    if (target.mode === 'dist') {
      if (!fs.existsSync(target.distPath)) {
        throw new Error(
          `Build not found at ${target.distPath}. Run "npm run build" first, or use --dev / --url.`
        );
      }
    }

    if (target.mode === 'dist' || target.mode === 'file') {
      const filePath = target.distPath ?? (target.url.startsWith('file:') ? fileURLToPath(target.url) : null);
      if (filePath && fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        report.meta.build = {
          path: filePath,
          bytes: stat.size,
          mtime: stat.mtime.toISOString(),
        };
      }
    }

    const loaded = loadSamples(opts.samples, report);
    report.sampleConfig = loaded;
    fs.writeFileSync(
      path.join(runDir, 'samples.json'),
      `${JSON.stringify({ path: loaded.path, usedFallback: loaded.usedFallback, samples: loaded.samples }, null, 2)}\n`
    );
    report.artifacts.samplesJson = path.join(runDir, 'samples.json');

    browser = await chromium.launch({ ...LAUNCH_OPTIONS, headless: !opts.headed });
    try {
      report.meta.browserVersion = browser.version();
    } catch {
      report.meta.browserVersion = 'unknown';
    }

    for (const viewport of VIEWPORTS) {
      await captureViewport(browser, viewport, target, report);
    }
  } catch (err) {
    const message = oneLine(err?.message ?? err, 1200);
    report.meta.fatal = message;
    addCheck(report, 'harness-fatal', 'Harness completed without a fatal error', false, oneLine(err?.stack ?? err, 2000));
    // The brief requires a report even when the app or harness dies.
    console.error(`[shoot] fatal: ${message}`);
  }

  const capturedMatrix = report.screenshots.filter(
    (shot) => shot.kind === 'shot' || shot.kind === 'chapter'
  ).length;
  addCheck(
    report,
    'matrix-complete',
    'Full screenshot matrix captured',
    capturedMatrix === report.meta.expectedImages,
    `${capturedMatrix} of ${report.meta.expectedImages} expected images`
  );

  try {
    contactPath = writeContactSheet(report);
    addCheck(
      report,
      'contact-sheet-html',
      'Contact sheet HTML written',
      fs.existsSync(contactPath) && fs.statSync(contactPath).size > 0,
      contactPath
    );
  } catch (err) {
    addCheck(
      report,
      'contact-sheet-html',
      'Contact sheet HTML written',
      false,
      oneLine(err?.message ?? err, 800)
    );
  }

  if (browser?.isConnected()) {
    try {
      await renderContactSheet(browser, contactPath, report);
    } catch (err) {
      addCheck(
        report,
        'contact-sheet-render',
        'Contact sheet renders from file:// with all images',
        false,
        oneLine(err?.message ?? err, 800)
      );
    }
  } else {
    addCheck(
      report,
      'contact-sheet-render',
      'Contact sheet renders from file:// with all images',
      false,
      'Browser unavailable (launch failed or disconnected)'
    );
  }

  const pass = report.checks.filter((check) => check.status === 'PASS').length;
  const fail = report.checks.filter((check) => check.status === 'FAIL').length;
  report.summary = {
    pass,
    fail,
    total: pass + fail,
    result: fail === 0 ? 'PASS' : 'FAIL',
  };

  try {
    report.artifacts.reportJson = path.join(runDir, 'report.json');
    report.artifacts.reportMarkdown = path.join(runDir, 'report.md');
    writeReports(report);
  } catch (err) {
    console.error(`[shoot] could not write report: ${err?.message ?? err}`);
    report.summary.fail += 1;
    report.summary.total += 1;
    report.summary.result = 'FAIL';
  }

  if (browser) {
    await browser.close().catch(() => {});
  }

  exitCode = report.summary.fail > 0 ? 1 : 0;
  process.exitCode = exitCode;

  console.log('');
  console.log(`Visual QA run: ${runId}`);
  console.log(`Target: ${report.meta.targetUrl}`);
  console.log(`Screenshots: ${report.screenshots.length}/${report.meta.expectedImages}`);
  console.log(`Checks: ${report.summary.pass} passed, ${report.summary.fail} failed`);
  console.log(`Contact sheet: ${contactPath}`);
  if (report.artifacts.contactSheetPng) {
    console.log(`Contact sheet screenshot: ${report.artifacts.contactSheetPng}`);
  }
  console.log(`Report: ${path.join(runDir, 'report.json')}`);
  console.log(`Result: ${report.summary.result} (exit ${exitCode})`);
  if (report.summary.fail > 0) {
    console.log('Failures:');
    for (const failure of report.failures.slice(0, 20)) {
      console.log(`  - ${failure.id}: ${oneLine(failure.detail, 300)}`);
    }
    if (report.failures.length > 20) console.log(`  ...and ${report.failures.length - 20} more`);
  }
}

await main();
