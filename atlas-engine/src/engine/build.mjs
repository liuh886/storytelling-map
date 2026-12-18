import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { validateSpecFile } from '../spec/validator.mjs';
import { loadRegistry, resolveDatasetPath } from '../data/registry.mjs';
import { readJsonFile } from '../spec/ajv.mjs';
import { DATA_ROOT, REPO_ROOT } from '../paths.mjs';
import { resolveTheme, themeCssVariables } from './themes.mjs';
import { prepareChoropleth } from './recipes/choropleth.mjs';
import { prepareBubbleCluster } from './recipes/bubble-cluster.mjs';

const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));
const BROWSER_ENTRY = path.resolve(ENGINE_DIR, 'browser/main.js');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`, 'utf8');
}

function htmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cssVarsBlock(theme) {
  const vars = themeCssVariables(theme);
  return `:root{${Object.entries(vars)
    .map(([key, value]) => `${key}:${value};`)
    .join('')}}`;
}

function renderHtml(spec, theme) {
  const title = htmlEscape(spec.title);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>${title} · Map Atlas</title>
<style>${cssVarsBlock(theme)}</style>
<link rel="stylesheet" href="./assets/engine.css">
</head>
<body>
<div id="atlas-app" class="atlas-app">
  <div id="atlas-map" class="atlas-map" role="application" aria-label="${title}"></div>
  <header class="atlas-title-card">
    <p class="atlas-kicker">MAP ATLAS</p>
    <h1 id="atlas-title"></h1>
    <p id="atlas-subtitle" class="atlas-subtitle"></p>
  </header>
  <div class="atlas-bottom">
    <aside id="atlas-legend" class="atlas-legend" aria-label="图例"></aside>
    <footer class="atlas-source-card">
      <p id="atlas-source" class="atlas-source"></p>
      <p id="atlas-source-links" class="atlas-source-links"></p>
      <p id="atlas-notes" class="atlas-notes"></p>
      <p id="atlas-asof" class="atlas-asof"></p>
      <p id="atlas-disclaimer" class="atlas-disclaimer"></p>
    </footer>
  </div>
  <p id="atlas-loading" class="atlas-loading" role="status">地图载入中…</p>
</div>
<noscript>此地图需要启用 JavaScript。</noscript>
<script>window.__ATLAS_BOOT__ = "./data/map.json";</script>
<script type="module" src="./assets/engine.js"></script>
</body>
</html>
`;
}

function prepareBasemap({ spec, registry, root, webDir, theme }) {
  const basemap = spec.basemap || { mode: 'none' };
  if (basemap.mode === 'pmtiles') {
    const entry = registry.get(basemap.dataset);
    if (!entry) throw new Error(`basemap dataset "${basemap.dataset}" not found`);
    const source = resolveDatasetPath(entry, root);
    const targetRelative = './data/basemap.pmtiles';
    const target = path.join(webDir, targetRelative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    return {
      mode: 'pmtiles',
      file: targetRelative,
      attribution: entry.license?.attribution || '',
      sourceTitle: entry.source?.title || '',
      theme: basemap.theme || 'light',
      themeTokens: theme,
      datasetId: entry.id,
    };
  }
  if (basemap.mode === 'local-style') {
    const stylePath = path.isAbsolute(basemap.stylePath) ? basemap.stylePath : path.resolve(root, basemap.stylePath);
    return {
      mode: 'local-style',
      style: readJsonFile(stylePath),
      attribution: '',
      theme: basemap.theme || 'light',
    };
  }
  return { mode: 'none', attribution: '', theme: basemap.theme || 'light' };
}

/**
 * Build one map.spec into a static web bundle plus a map.json payload.
 * @param {string} specPath
 * @param {{outRoot?:string, root?:string, dataRoot?:string, recipesRoot?:string}} [opts]
 */
export async function buildSpec(specPath, opts = {}) {
  const validation = validateSpecFile(specPath, opts);
  if (!validation.ok) {
    const error = new Error(`spec validation failed:\n${validation.errors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('\n')}`);
    error.code = 'SPEC_INVALID';
    error.validation = validation;
    throw error;
  }
  const spec = readJsonFile(specPath);
  const root = path.resolve(opts.root || REPO_ROOT);
  const dataRoot = opts.dataRoot ? path.resolve(opts.dataRoot) : opts.root ? path.join(root, 'atlas-data') : DATA_ROOT;
  const registryResult = loadRegistry({ dataRoot });
  if (!registryResult.ok) throw new Error(registryResult.errors.map((e) => e.message).join('; '));
  const registry = registryResult.byId;
  const theme = resolveTheme(spec.theme || 'neutral');
  const outRoot = opts.outRoot ? path.resolve(opts.outRoot) : path.join(REPO_ROOT, 'atlas-output');
  const webDir = path.join(outRoot, spec.id, 'web');
  fs.rmSync(webDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(webDir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });

  const basemapPayload = prepareBasemap({ spec, registry, root, webDir, theme });
  const layersPayload = [];
  const sourceEntries = new Map();
  if (basemapPayload.datasetId) {
    const entry = registry.get(basemapPayload.datasetId);
    if (entry) sourceEntries.set(entry.id, entry);
  }

  for (const layer of spec.layers) {
    const entry = registry.get(layer.data.dataset);
    if (!entry) throw new Error(`dataset "${layer.data.dataset}" not found`);
    sourceEntries.set(entry.id, entry);
    if (entry.format !== 'geojson') {
      throw new Error(`layer "${layer.id}" currently supports geojson datasets only (got ${entry.format})`);
    }
    const dataset = readJsonFile(resolveDatasetPath(entry, root));
    if (layer.data.filter && typeof layer.data.filter === 'object') {
      const filter = layer.data.filter;
      dataset.features = (dataset.features || []).filter((feature) =>
        Object.entries(filter).every(([key, expected]) => {
          const actual = feature?.properties?.[key];
          return Array.isArray(expected) ? expected.includes(actual) : actual === expected;
        })
      );
    }
    const params = layer.params || {};
    if (layer.recipe === 'choropleth') {
      const plan = prepareChoropleth({ dataset, params, theme, layerTitle: layer.legend?.title || layer.title });
      layersPayload.push({
        id: layer.id,
        recipe: layer.recipe,
        title: layer.title || layer.id,
        description: layer.description || '',
        visible: layer.visible !== false,
        tooltip: layer.tooltip || [],
        legend: layer.legend || {},
        data: plan.features,
        layerLegend: plan.legend,
        render: {
          opacity: plan.opacity,
          strokeColor: plan.strokeColor,
          strokeWidth: plan.strokeWidth,
        },
        stats: plan.stats,
      });
    } else if (layer.recipe === 'bubble-cluster') {
      const plan = prepareBubbleCluster({ dataset, params, theme, layerTitle: layer.legend?.title || layer.title });
      layersPayload.push({
        id: layer.id,
        recipe: layer.recipe,
        title: layer.title || layer.id,
        description: layer.description || '',
        visible: layer.visible !== false,
        tooltip: layer.tooltip || [],
        legend: layer.legend || {},
        data: { points: plan.points },
        layerLegend: plan.legend,
        render: {
          color: plan.color,
          opacity: plan.opacity,
          cluster: plan.cluster,
        },
        stats: plan.stats,
      });
    } else {
      throw new Error(`recipe "${layer.recipe}" has no engine implementation yet`);
    }
  }

  const payload = {
    specVersion: spec.specVersion,
    generatedAt: new Date().toISOString(),
    spec: {
      id: spec.id,
      title: spec.title,
      subtitle: spec.subtitle || '',
      description: spec.description || '',
      tags: spec.tags || [],
      theme: spec.theme || 'neutral',
      view: spec.view,
      basemap: spec.basemap || { mode: 'none' },
      legend: spec.legend || {},
      annotations: spec.annotations,
      outputs: spec.outputs,
    },
    theme: { name: theme.name, tokens: theme },
    basemap: basemapPayload,
    layers: layersPayload,
    sources: [...sourceEntries.values()].map((entry) => ({
      id: entry.id,
      title: entry.title,
      publisher: entry.source?.publisher || entry.title,
      url: entry.source?.url || '',
      license: entry.license?.name || '',
      version: entry.version,
    })),
  };

  writeJson(path.join(webDir, 'data/map.json'), payload);
  fs.writeFileSync(path.join(webDir, 'index.html'), renderHtml(spec, theme), 'utf8');

  await esbuild.build({
    entryPoints: [BROWSER_ENTRY],
    bundle: true,
    format: 'esm',
    outfile: path.join(webDir, 'assets/engine.js'),
    minify: true,
    legalComments: 'none',
    sourcemap: false,
    target: ['chrome100', 'safari15'],
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });

  /* MapLibre GL JS spawns its worker relative to the bundled engine URL
   * (new URL('./maplibre-gl-worker.mjs', import.meta.url)); ship the worker
   * beside engine.js so the page stays fully local/offline. */
  const workerSource = path.resolve(
    ENGINE_DIR,
    '../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'
  );
  fs.copyFileSync(workerSource, path.join(webDir, 'assets/maplibre-gl-worker.mjs'));

  return {
    ok: true,
    specId: spec.id,
    title: spec.title,
    outRoot,
    webDir,
    indexPath: path.join(webDir, 'index.html'),
    layers: layersPayload.map((layer) => ({ id: layer.id, recipe: layer.recipe, stats: layer.stats })),
    outputs: validation.summary.outputs,
    basemap: basemapPayload.mode,
    theme: theme.name,
  };
}
