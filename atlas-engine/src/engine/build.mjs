import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitLayers, writeChunk, pruneProperties, slimGeoJsonCollection } from './chunks.mjs';
import esbuild from 'esbuild';
import { validateSpecFile } from '../spec/validator.mjs';
import { loadRegistry, resolveDatasetPath } from '../data/registry.mjs';
import { readJsonFile } from '../spec/ajv.mjs';
import { CARD_LAYOUTS_ROOT, DATA_ROOT, LAYERS_ROOT, REPO_ROOT, STYLES_ROOT } from '../paths.mjs';
import { normalizeAssetBaseUrl, resolvePublicAssetUrl } from './asset-url.mjs';
import { RASTER_VARIANT_PROJECTIONS, projectionById, supportsBasemap } from './browser/projections.js';
import { resolveSpecLayers } from '../layers.mjs';
import { collectTokenRefs, loadStyles, resolveParamTokens, resolveSpecTheme, tokenMap } from '../styles.mjs';
import { resolveTheme, themeCssVariables } from './themes.mjs';
import { prepareChoropleth } from './recipes/choropleth.mjs';
import { prepareBubbleCluster } from './recipes/bubble-cluster.mjs';
import { preparePolygons } from './recipes/polygons.mjs';
import { prepareLines } from './recipes/lines.mjs';
import { prepareSymbols } from './recipes/symbols.mjs';
import { prepareLabels } from './recipes/labels.mjs';

const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));
const BROWSER_ENTRY = path.resolve(ENGINE_DIR, 'browser/main.js');

function countCoordsVertices(coords) {
  if (!Array.isArray(coords) || coords.length === 0) return 0;
  if (typeof coords[0] === 'number') return 1;
  let total = 0;
  for (let i = 0; i < coords.length; i += 1) total += countCoordsVertices(coords[i]);
  return total;
}

function countGeometryVertices(geometry) {
  if (!geometry || typeof geometry !== 'object') return 0;
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    let total = 0;
    for (let i = 0; i < geometry.geometries.length; i += 1) total += countGeometryVertices(geometry.geometries[i]);
    return total;
  }
  return countCoordsVertices(geometry.coordinates);
}

function countVertices(collection) {
  if (!collection || !Array.isArray(collection.features)) return 0;
  let total = 0;
  for (let i = 0; i < collection.features.length; i += 1) {
    total += countGeometryVertices(collection.features[i]?.geometry);
  }
  return total;
}

function collectLayerKeepKeys(layer, cardSpec, locales) {
  const keep = new Set();
  const addField = (field) => {
    if (typeof field !== 'string' || !field) return;
    keep.add(field);
    for (const locale of locales) keep.add(`${field}_${locale}`);
  };
  if (layer.recipe === 'polygons') addField('name');
  const params = layer.params || {};
  for (const key of [
    'categoryField', 'valueField', 'labelField', 'groupField',
    'textField', 'subField', 'latField', 'lonField',
    'labelLonField', 'labelLatField', 'leaderField', 'toneField', 'sizeField',
  ]) {
    addField(params[key]);
  }
  if (layer.data?.filter && typeof layer.data.filter === 'object') {
    for (const key of Object.keys(layer.data.filter)) keep.add(key);
  }
  if (cardSpec && (!Array.isArray(cardSpec.layers) || !cardSpec.layers.length || cardSpec.layers.includes(layer.id))) {
    const matchField = cardSpec.matchField || 'name';
    addField(matchField);
    addField(`${matchField}_en`);
    if (matchField === 'name') addField('label');
  }
  if (layer.search && typeof layer.search === 'object') {
    addField(layer.search.titleField);
    addField(layer.search.idField);
    for (const item of layer.search.fields || []) {
      addField(typeof item === 'string' ? item : item?.field);
    }
    for (const item of layer.search.subtitleFields || []) {
      addField(typeof item === 'string' ? item : item?.field);
    }
  }
  return keep;
}

function stripMapLibreControlSvgsPlugin() {
  return {
    name: 'strip-maplibre-control-svgs',
    setup(build) {
      build.onLoad({ filter: /maplibre-gl[\\/]+dist[\\/]+maplibre-gl\.css$/ }, (args) => {
        const raw = fs.readFileSync(args.path, 'utf8');
        const stripped = raw.replace(
          /background-image:\s*url\((?:"data:image\/svg\+xml[^"]*"|'data:image\/svg\+xml[^']*')\)\s*;?/g,
          ''
        );
        return { contents: stripped, loader: 'css', resolveDir: path.dirname(args.path) };
      });
    },
  };
}

function externalFontPlaceholderPlugin() {
  return {
    name: 'external-font-placeholder',
    setup(build) {
      build.onResolve({ filter: /^__ATLAS_SERIF_FONT_URL__$/ }, (args) => ({
        path: args.path,
        external: true,
      }));
    },
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function versionSplitJsBundles(assetsDir, metafile) {
  const depsByFile = new Map();
  for (const [outKey, meta] of Object.entries(metafile?.outputs || {})) {
    const rel = path.relative(assetsDir, path.resolve(outKey)).replaceAll('\\', '/');
    if (!rel.endsWith('.js') || rel.includes('/')) continue;
    const deps = [];
    for (const imp of meta.imports || []) {
      if (imp.external) continue;
      const depRel = path.relative(assetsDir, path.resolve(imp.path)).replaceAll('\\', '/');
      if (depRel !== rel && depRel.endsWith('.js') && !depRel.includes('/')) {
        deps.push(depRel);
      }
    }
    depsByFile.set(rel, deps);
  }

  const order = [];
  const visiting = new Set();
  const visited = new Set();
  const visit = (name) => {
    if (visited.has(name)) return;
    if (visiting.has(name)) {
      throw new Error(`Circular JS chunk dependency involving ${name}`);
    }
    visiting.add(name);
    for (const dep of [...(depsByFile.get(name) || [])].sort()) {
      if (depsByFile.has(dep)) visit(dep);
    }
    visiting.delete(name);
    visited.add(name);
    order.push(name);
  };
  for (const name of [...depsByFile.keys()].sort()) visit(name);

  const renamed = new Map();
  for (const origName of order) {
    const filePath = path.join(assetsDir, origName);
    let code = fs.readFileSync(filePath, 'utf8');
    let changed = false;
    for (const [depOrig, depVersioned] of [...renamed.entries()].sort((a, b) => b[0].length - a[0].length)) {
      const pattern = new RegExp(`(?<=['"\`])\\.\\/${escapeRegExp(depOrig)}(?=['"\`])`, 'g');
      const next = code.replace(pattern, `./${depVersioned}`);
      if (next !== code) {
        code = next;
        changed = true;
      }
    }
    if (changed) fs.writeFileSync(filePath, code, 'utf8');
    const { name: stem, ext } = path.parse(origName);
    const versioned = `${stem}.${fingerprint(filePath)}${ext}`;
    fs.renameSync(filePath, path.join(assetsDir, versioned));
    renamed.set(origName, versioned);
  }

  for (const [origName, versioned] of renamed.entries()) {
    const code = fs.readFileSync(path.join(assetsDir, versioned), 'utf8');
    for (const depOrig of renamed.keys()) {
      const pattern = new RegExp(`(?<=['"\`])\\.\\/${escapeRegExp(depOrig)}(?=['"\`])`);
      if (pattern.test(code)) {
        throw new Error(`Unrewritten chunk reference "./${depOrig}" in ${origName} (${versioned})`);
      }
    }
  }

  if (!renamed.has('engine.js')) {
    throw new Error('esbuild did not emit assets/engine.js');
  }
  return renamed;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`, 'utf8');
}

function displayText(value, fallback = 'zh') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value[fallback] ?? value.zh ?? Object.values(value).find(Boolean) ?? '';
  }
  return String(value ?? '');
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

function fingerprint(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
}

function sha256Hex(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function repoRelativePosix(root, filePath) {
  const rel = path.relative(root, filePath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`asset path escapes repository root: ${filePath}`);
  }
  return rel.replaceAll('\\', '/');
}

function versionAsset(webDir, name) {
  const file = path.join(webDir, 'assets', name);
  const { name: stem, ext } = path.parse(name);
  const versioned = `${stem}.${fingerprint(file)}${ext}`;
  fs.renameSync(file, path.join(webDir, 'assets', versioned));
  return './assets/' + versioned;
}

function renderHtml(spec, theme, assets) {
  const title = htmlEscape(displayText(spec.title, spec.i18n?.default || 'zh'));
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>${title} · Map Atlas</title>
<style>${cssVarsBlock(theme)}</style>
<link rel="preload" as="font" type="font/woff2" href="${assets.font}" crossorigin>
<link rel="stylesheet" href="${assets.css}">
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
    <footer class="atlas-source-card" id="atlas-source-card" data-collapsed="false">
      <div class="atlas-source-summary">
        <span id="atlas-disclaimer" class="atlas-disclaimer"></span>
        <button type="button" class="atlas-source-toggle" id="atlas-source-toggle" aria-expanded="true" aria-controls="atlas-source-detail">
          <span class="atlas-source-toggle-label" id="atlas-source-toggle-label"></span>
          <svg class="atlas-source-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <div id="atlas-source-detail" class="atlas-source-detail">
        <p id="atlas-source" class="atlas-source"></p>
        <p id="atlas-source-links" class="atlas-source-links"></p>
        <p id="atlas-notes" class="atlas-notes"></p>
        <p id="atlas-asof" class="atlas-asof"></p>
      </div>
    </footer>
  </div>
  <p id="atlas-loading" class="atlas-loading" role="status">地图载入中…</p>
</div>
<noscript>此地图需要启用 JavaScript。</noscript>
<script>window.__ATLAS_BOOT__ = "./data/map.json"; window.__ATLAS_WORKERS__ = ${JSON.stringify(assets.workers)};</script>
<script type="module" src="${assets.js}"></script>
</body>
</html>
`;
}

function prepareBasemap({ spec, registry, root, webDir, theme, assetBaseUrl }) {
  const basemap = spec.basemap || { mode: 'none' };
  if (basemap.mode === 'pmtiles') {
    const entry = registry.get(basemap.dataset);
    if (!entry) throw new Error(`basemap dataset "${basemap.dataset}" not found`);
    const source = resolveDatasetPath(entry, root);
    let fileUrl;
    if (assetBaseUrl) {
      if (entry.license?.redistributable !== true) {
        throw new Error(`basemap dataset "${entry.id}" is not marked redistributable and cannot use ATLAS_ASSET_BASE_URL`);
      }
      fileUrl = resolvePublicAssetUrl(assetBaseUrl, repoRelativePosix(root, source), sha256Hex(source));
    } else {
      const targetRelative = './data/basemap.pmtiles';
      const target = path.join(webDir, targetRelative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
      fileUrl = targetRelative;
    }
    return {
      mode: 'pmtiles',
      file: fileUrl,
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

function prepareVectorFields({ spec, root, webDir }) {
  const hasWind = spec.layers.some(
    (layer) => layer.id === 'ocean-wind' || layer.data?.dataset === 'world-ocean-wind-streamlines'
  );
  const hasCurrents = spec.layers.some(
    (layer) => layer.id === 'ocean-currents' || layer.data?.dataset === 'world-ocean-current-streamlines'
  );
  if (!hasWind && !hasCurrents) return null;

  const vfDir = path.join(root, 'atlas-data', 'datasets', 'global-layers', 'vector-fields');
  const manifestPath = path.join(vfDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;

  const rawManifest = readJsonFile(manifestPath);
  if (!rawManifest || rawManifest.format !== 'atlas-vector-field-v1' || !rawManifest.fields || typeof rawManifest.fields !== 'object') {
    return null;
  }

  const wantedIds = [];
  if (hasWind) wantedIds.push('wind-gfs', 'wind-ascat');
  if (hasCurrents) wantedIds.push('currents');

  const copied = new Map();
  const copyFieldAsset = (rawFile) => {
    if (typeof rawFile !== 'string' || !rawFile.trim()) return null;
    const source = path.resolve(vfDir, rawFile);
    if (source !== vfDir && !source.startsWith(vfDir + path.sep)) {
      throw new Error(`vector field asset escapes vector-fields directory: ${rawFile}`);
    }
    if (!fs.existsSync(source)) return null;
    if (copied.has(source)) return copied.get(source);
    const parsed = path.parse(rawFile);
    const stem = parsed.name.replace(/[^\w-]/g, '-') || 'field';
    const ext = parsed.ext.toLowerCase() || '.png';
    const targetName = `vf-${stem}.${fingerprint(source)}${ext}`;
    const target = path.join(webDir, 'data', targetName);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    const relativeUrl = `./data/${targetName}`;
    copied.set(source, relativeUrl);
    return relativeUrl;
  };

  const fields = {};
  for (const fieldId of wantedIds) {
    const rawField = rawManifest.fields[fieldId];
    if (!rawField || typeof rawField !== 'object') continue;
    const globalFile = copyFieldAsset(rawField.global?.file);
    if (!globalFile) continue;
    const nextField = {
      ...rawField,
      global: { ...rawField.global, file: globalFile },
    };
    if (Array.isArray(rawField.regions)) {
      const regions = [];
      for (const region of rawField.regions) {
        if (!region || typeof region !== 'object') continue;
        const regionFile = copyFieldAsset(region.file);
        if (!regionFile) continue;
        regions.push({ ...region, file: regionFile });
      }
      nextField.regions = regions;
    }
    fields[fieldId] = nextField;
  }

  if (!Object.keys(fields).length) return null;
  return { ...rawManifest, fields };
}

/**
 * Build one map.spec into a static web bundle plus a map.json payload.
 * @param {string} specPath
 * @param {{outRoot?:string, root?:string, dataRoot?:string, recipesRoot?:string, compact?:boolean, assetBaseUrl?:string|null}} [opts]
 */
export async function buildSpec(specPath, opts = {}) {
  const assetBaseUrl = normalizeAssetBaseUrl(
    Object.hasOwn(opts, 'assetBaseUrl') ? opts.assetBaseUrl : process.env.ATLAS_ASSET_BASE_URL
  );
  const layersRoot = opts.layersRoot ? path.resolve(opts.layersRoot) : opts.root ? path.join(path.resolve(opts.root), 'atlas-layers') : LAYERS_ROOT;
  const stylesRoot = opts.stylesRoot
    ? path.resolve(opts.stylesRoot)
    : opts.root && fs.existsSync(path.join(path.resolve(opts.root), 'atlas-styles', 'registry.json'))
      ? path.join(path.resolve(opts.root), 'atlas-styles')
      : STYLES_ROOT;
  const validation = validateSpecFile(specPath, { ...opts, layersRoot, stylesRoot });
  if (!validation.ok) {
    const error = new Error(`spec validation failed:\n${validation.errors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('\n')}`);
    error.code = 'SPEC_INVALID';
    error.validation = validation;
    throw error;
  }
  const rawSpec = readJsonFile(specPath);
  const layerResult = resolveSpecLayers(rawSpec, { layersRoot });
  if (layerResult.errors.length) throw new Error(layerResult.errors.map((e) => e.message).join('; '));
  const spec = { ...rawSpec, layers: layerResult.layers };
  const root = path.resolve(opts.root || REPO_ROOT);
  const dataRoot = opts.dataRoot ? path.resolve(opts.dataRoot) : opts.root ? path.join(root, 'atlas-data') : DATA_ROOT;
  const registryResult = loadRegistry({ dataRoot });
  if (!registryResult.ok) throw new Error(registryResult.errors.map((e) => e.message).join('; '));
  const registry = registryResult.byId;
  const stylesResult = loadStyles({ stylesRoot });
  const resolvedTheme = resolveSpecTheme(rawSpec, stylesResult);
  if (resolvedTheme.errors.length) throw new Error(resolvedTheme.errors.map((e) => e.message).join('; '));
  const styleTokens = tokenMap(resolvedTheme.tokens);
  const theme = { ...resolvedTheme.tokens, name: resolvedTheme.name };
  const styleOptions = [];
  for (const style of stylesResult.styles || []) {
    if (style.kind !== 'map') continue;
    const tokens = style.id === resolvedTheme.name ? { ...resolvedTheme.tokens } : { ...style.tokens };
    styleOptions.push({
      id: style.id,
      title: style.title || style.id,
      description: style.description || '',
      tokens,
    });
  }
  const styleDisplayOrder = ['atlas-coast', 'atlas-warm', 'silk', 'neutral', 'blueprint', 'terrain', 'mono', 'ocean-dark', 'ocean-light'];
  styleOptions.sort((a, b) => {
    const ia = styleDisplayOrder.indexOf(a.id);
    const ib = styleDisplayOrder.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const effectiveBasemap = rawSpec.basemap || (resolvedTheme.style && resolvedTheme.style.basemap) || { mode: 'none' };
  const declaredProjection = rawSpec.view?.projection || 'mercator';
  if (!supportsBasemap(projectionById(declaredProjection), effectiveBasemap.mode || 'none')) {
    const error = new Error(`projection "${declaredProjection}" is not supported with basemap mode "${effectiveBasemap.mode || 'none'}"`);
    error.code = 'PROJECTION_BASEMAP_INCOMPATIBLE';
    throw error;
  }
  const outRoot = opts.outRoot ? path.resolve(opts.outRoot) : path.join(REPO_ROOT, 'atlas-output');
  const protectedDirs = [
    path.resolve(root, 'global-oil-gas'),
    path.resolve(root, 'coastal-cities/atlas'),
  ];
  if (protectedDirs.includes(outRoot)) {
    const error = new Error(
      `Refusing to build directly into published showcase directory "${outRoot}" (creates nested <id>/web/). Build to --out atlas-output and run stage_global_oil_gas.py / stage_coastal_atlas.py instead.`
    );
    error.code = 'OUT_DIR_PROTECTED';
    throw error;
  }
  const webDir = path.join(outRoot, spec.id, 'web');
  fs.rmSync(webDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(webDir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });

  const basemapPayload = prepareBasemap({ spec: { ...spec, basemap: effectiveBasemap }, registry, root, webDir, theme, assetBaseUrl });
  const vectorFieldsPayload = prepareVectorFields({ spec, root, webDir });
  const cardSpec = rawSpec.infoCard || rawSpec.cityCard;
  const locales = spec.i18n?.locales || ['zh', 'en'];
  const layersPayload = [];
  const keepKeysByLayerId = new Map();
  const sourceEntries = new Map();
  if (basemapPayload.datasetId) {
    const entry = registry.get(basemapPayload.datasetId);
    if (entry) sourceEntries.set(entry.id, entry);
  }

  function resolveLegend(planLegend, layer, allowManual = true) {
    const plan = planLegend || { title: layer.legend?.title || layer.title || layer.id, items: [] };
    if (layer.legend?.visible === false) {
      return { title: '', items: [], missing: 0 };
    }
    const manualItems = Array.isArray(layer.legend?.items) && layer.legend.items.length > 0 ? layer.legend.items : null;
    return {
      ...plan,
      title: layer.legend?.title || plan.title || layer.title || layer.id,
      items: allowManual && manualItems ? manualItems : plan.items || [],
    };
  }

  /* Runtime style switcher support: precompute render/legend variants for every
   * renderable style when a layer binds params to @tokens. The browser can then
   * recolour existing MapLibre layers without rebuilding the bundle. */
  function computeStyleVariants(layer, recipe, dataset, layerTitle, allowManual) {
    if (!styleOptions.length || collectTokenRefs(layer.params || {}).length === 0) return null;
    const variants = {};
    for (const option of styleOptions) {
      let plan;
      try {
        const optionParams = resolveParamTokens(layer.params || {}, tokenMap(option.tokens));
        const optionTheme = { ...option.tokens, name: option.id };
        if (recipe === 'choropleth') {
          plan = prepareChoropleth({ dataset, params: optionParams, theme: optionTheme, layerTitle, skipFeatures: true });
        } else if (recipe === 'bubble-cluster') {
          plan = prepareBubbleCluster({ dataset, params: optionParams, theme: optionTheme, layerTitle, skipFeatures: true });
        } else if (recipe === 'polygons') {
          plan = preparePolygons({ dataset, params: optionParams, theme: optionTheme, layerTitle, skipFeatures: true });
        } else if (recipe === 'lines') {
          plan = prepareLines({ dataset, params: optionParams, theme: optionTheme, layerTitle, skipFeatures: true });
        } else if (recipe === 'symbols') {
          plan = prepareSymbols({ dataset, params: optionParams, theme: optionTheme, layerTitle, skipFeatures: true });
        } else {
          continue;
        }
      } catch (err) {
        console.warn(`[atlas-build] skipped style variant "${option.id}" for layer "${layer.id}": ${err?.message || err}`);
        continue;
      }
      if (recipe === 'choropleth') {
        variants[option.id] = {
          render: { opacity: plan.opacity, strokeColor: plan.strokeColor, strokeWidth: plan.strokeWidth },
          layerLegend: resolveLegend(plan.legend, layer, false),
          noDataColor: plan.legend.noDataColor,
        };
      } else if (recipe === 'bubble-cluster') {
        variants[option.id] = {
          render: plan.render,
          layerLegend: resolveLegend(plan.legend, layer, false),
        };
      } else {
        variants[option.id] = {
          render: plan.render,
          layerLegend: resolveLegend(plan.legend, layer, allowManual),
        };
      }
    }
    return Object.keys(variants).length ? variants : null;
  }

  for (const layer of spec.layers) {
    const entry = registry.get(layer.data.dataset);
    if (!entry) throw new Error(`dataset "${layer.data.dataset}" not found`);
    sourceEntries.set(entry.id, entry);
    const params = resolveParamTokens(layer.params || {}, styleTokens);
    const common = {
      id: layer.id,
      recipe: layer.recipe,
      role: layer.role || (layer.recipe === 'labels' ? 'annotation' : 'theme'),
      title: layer.title || layer.id,
      description: layer.description || '',
      visible: layer.visible !== false,
      toggleable: layer.toggleable === true,
      tooltip: layer.tooltip || [],
      legend: layer.legend || {},
      ...(layer.animation ? { animation: layer.animation } : {}),
      ...(layer.search !== undefined ? { search: layer.search } : {}),
    };

    if (layer.recipe === 'raster') {
      if (entry.format !== 'raster') {
        throw new Error(`raster layer "${layer.id}" requires a raster dataset (got ${entry.format})`);
      }
      const sourcePath = resolveDatasetPath(entry, root);
      const ext = path.extname(sourcePath).toLowerCase() || '.png';
      if (assetBaseUrl && entry.license?.redistributable !== true) {
        throw new Error(`raster dataset "${entry.id}" is not marked redistributable and cannot use ATLAS_ASSET_BASE_URL`);
      }
      const imageUrl = assetBaseUrl
        ? resolvePublicAssetUrl(assetBaseUrl, repoRelativePosix(root, sourcePath), sha256Hex(sourcePath))
        : (() => {
          const imageName = `${layer.id}.${fingerprint(sourcePath)}${ext}`;
          fs.copyFileSync(sourcePath, path.join(webDir, 'data', imageName));
          return `./data/${imageName}`;
        })();
      const projectionImages = {};
      const missingVariants = RASTER_VARIANT_PROJECTIONS.filter(
        (projectionId) => !Object.hasOwn(entry.projectionVariants || {}, projectionId)
      );
      if (missingVariants.length) {
        throw new Error(`raster dataset "${entry.id}" is missing projection variants: ${missingVariants.join(', ')}`);
      }
      for (const [projectionId, variantRel] of Object.entries(entry.projectionVariants || {})) {
        const variantSource = path.isAbsolute(variantRel) ? variantRel : path.resolve(root, variantRel);
        if (!fs.existsSync(variantSource)) {
          throw new Error(`raster projection variant missing for ${entry.id} (${projectionId}): ${variantRel}`);
        }
        if (assetBaseUrl) {
          projectionImages[projectionId] = resolvePublicAssetUrl(
            assetBaseUrl,
            repoRelativePosix(root, variantSource),
            sha256Hex(variantSource)
          );
        } else {
          const variantExt = path.extname(variantSource).toLowerCase() || ext;
          const variantName = `${layer.id}.${fingerprint(variantSource)}.${projectionId}${variantExt}`;
          fs.copyFileSync(variantSource, path.join(webDir, 'data', variantName));
          projectionImages[projectionId] = `./data/${variantName}`;
        }
      }
      layersPayload.push({
        ...common,
        ...(layer.visible === false ? { deferred: true } : {}),
        data: null,
        layerLegend: resolveLegend(
          { title: layer.legend?.title || layer.title || layer.id, items: [] },
          layer
        ),
        render: {
          image: imageUrl,
          ...(Object.keys(projectionImages).length ? { projectionImages } : {}),
          bounds: entry.bounds,
          opacity: params.opacity ?? 0.9,
          minZoom: params.minZoom,
          maxZoom: params.maxZoom,
          resampling: params.resampling || 'linear',
        },
        stats: {
          format: 'raster',
          bounds: entry.bounds,
          valueRange: entry.valueRange || null,
          unit: entry.unit || null,
        },
      });
      continue;
    }

    if (entry.format !== 'geojson') {
      throw new Error(`layer "${layer.id}" (${layer.recipe}) supports geojson datasets only (got ${entry.format})`);
    }
    keepKeysByLayerId.set(layer.id, collectLayerKeepKeys(layer, cardSpec, locales));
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
    const layerTitle = layer.legend?.title || layer.title || layer.id;

    if (layer.recipe === 'choropleth') {
      const plan = prepareChoropleth({ dataset, params, theme, layerTitle });
      const payloadLayer = {
        ...common,
        data: plan.features,
        layerLegend: resolveLegend(plan.legend, layer, false),
        render: {
          opacity: plan.opacity,
          strokeColor: plan.strokeColor,
          strokeWidth: plan.strokeWidth,
        },
        stats: plan.stats,
      };
      const variants = computeStyleVariants(layer, 'choropleth', dataset, layerTitle, false);
      if (variants) payloadLayer.styleVariants = variants;
      layersPayload.push(payloadLayer);
    } else if (layer.recipe === 'bubble-cluster') {
      const plan = prepareBubbleCluster({ dataset, params, theme, layerTitle });
      const payloadLayer = {
        ...common,
        data: { points: plan.points },
        layerLegend: resolveLegend(plan.legend, layer, false),
        render: {
          color: plan.color,
          opacity: plan.opacity,
          cluster: plan.cluster,
        },
        stats: plan.stats,
      };
      const variants = computeStyleVariants(layer, 'bubble-cluster', dataset, layerTitle, false);
      if (variants) payloadLayer.styleVariants = variants;
      layersPayload.push(payloadLayer);
    } else if (layer.recipe === 'polygons') {
      const plan = preparePolygons({ dataset, params, theme, layerTitle });
      const payloadLayer = {
        ...common,
        data: plan.features,
        layerLegend: resolveLegend(plan.legend, layer),
        render: plan.render,
        stats: plan.stats,
      };
      const variants = computeStyleVariants(layer, 'polygons', dataset, layerTitle, true);
      if (variants) payloadLayer.styleVariants = variants;
      layersPayload.push(payloadLayer);
    } else if (layer.recipe === 'lines') {
      const plan = prepareLines({ dataset, params, theme, layerTitle });
      const payloadLayer = {
        ...common,
        data: plan.features,
        layerLegend: resolveLegend(plan.legend, layer),
        render: plan.render,
        stats: plan.stats,
      };
      const variants = computeStyleVariants(layer, 'lines', dataset, layerTitle, true);
      if (variants) payloadLayer.styleVariants = variants;
      layersPayload.push(payloadLayer);
    } else if (layer.recipe === 'symbols') {
      const plan = prepareSymbols({ dataset, params, theme, layerTitle });
      const payloadLayer = {
        ...common,
        data: plan.features,
        layerLegend: resolveLegend(plan.legend, layer),
        render: plan.render,
        stats: plan.stats,
      };
      const variants = computeStyleVariants(layer, 'symbols', dataset, layerTitle, true);
      if (variants) payloadLayer.styleVariants = variants;
      layersPayload.push(payloadLayer);
    } else if (layer.recipe === 'labels') {
      const plan = prepareLabels({ dataset, params });
      layersPayload.push({
        ...common,
        data: { labels: plan.labels },
        layerLegend: resolveLegend(plan.legend, layer),
        render: plan.render,
        stats: plan.stats,
      });
    } else {
      throw new Error(`recipe "${layer.recipe}" has no engine implementation yet`);
    }
  }

  let cardPayload = null;
  if (cardSpec && typeof cardSpec.dataset === 'string') {
    const entry = registry.get(cardSpec.dataset);
    if (!entry) throw new Error(`card dataset "${cardSpec.dataset}" not found`);
    if (entry.format !== 'geojson') throw new Error(`card dataset "${entry.id}" must be geojson`);
    const dataset = readJsonFile(resolveDatasetPath(entry, root));
    const matchField = cardSpec.matchField || 'name';
    const cardFeatures = dataset.features || [];
    if (!cardFeatures.some((f) => f?.properties && (f.properties[matchField] !== undefined || f.properties[`${matchField}_en`] !== undefined))) {
      throw new Error(`card dataset "${entry.id}" has no "${matchField}" field`);
    }
    sourceEntries.set(entry.id, entry);
    const details = cardFeatures.map(f => f.properties || {});
    const layout = cardSpec.layout || readJsonFile(path.join(CARD_LAYOUTS_ROOT, 'coastal-city.json'));
    const titleField = layout.titleField || matchField;
    const indexFields = [matchField, matchField + '_en', titleField, titleField + '_en', 'lon', 'lat', 'aggregate'];
    cardPayload = {
      dataset: entry.id,
      matchField,
      layout,
      layers: Array.isArray(cardSpec.layers) && cardSpec.layers.length ? cardSpec.layers : null,
      title: cardSpec.title || null,
      entries: details.map(item => Object.fromEntries(indexFields.map(key => [key, item[key]]))),
      detailsUrl: writeChunk(webDir, 'cards-' + entry.id, details),
    };
  }

  const payload = {
    specVersion: spec.specVersion,
    ...(process.env.SOURCE_DATE_EPOCH ? {
      generatedAt: new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString(),
    } : {}),
    spec: {
      id: spec.id,
      title: spec.title,
      subtitle: spec.subtitle || '',
      description: spec.description || '',
      tags: spec.tags || [],
      theme: resolvedTheme.name,
      style: rawSpec.style,
      styleSwitcher: rawSpec.styleSwitcher === true,
      i18n: spec.i18n,
      view: spec.view,
      basemap: effectiveBasemap,
      legend: spec.legend || {},
      annotations: spec.annotations,
      outputs: spec.outputs,
      ...(rawSpec.bathymetry !== undefined ? { bathymetry: rawSpec.bathymetry } : {}),
      ...(rawSpec.search !== undefined ? { search: rawSpec.search } : {}),
    },
    theme: { name: theme.name, tokens: theme, defaultStyle: resolvedTheme.name, options: styleOptions },
    basemap: basemapPayload,
    ...(vectorFieldsPayload ? { vectorFields: vectorFieldsPayload } : {}),
    [rawSpec.infoCard ? 'infoCard' : 'cityCard']: cardPayload,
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

  if (opts.compact) {
    for (const layer of layersPayload) pruneProperties(layer, cardPayload, locales);
  }
  const maxZoom = Number(spec.view?.maxZoom ?? 22);
  for (const layer of layersPayload) {
    if (!['lines', 'polygons', 'symbols', 'choropleth'].includes(layer.recipe)) continue;
    if (layer.data?.type !== 'FeatureCollection') continue;
    let maxDecimals = null;
    if (maxZoom <= 12) {
      if ((layer.recipe === 'polygons' || layer.recipe === 'lines' || layer.recipe === 'choropleth') &&
          maxZoom <= 9 && countVertices(layer.data) > 20000) {
        maxDecimals = 4;
      } else {
        maxDecimals = 5;
      }
    }
    layer.data = slimGeoJsonCollection(layer.data, {
      maxDecimals,
      dropEmptyStrings: true,
      keepKeys: keepKeysByLayerId.get(layer.id) || null,
    });
  }
  splitLayers(webDir, layersPayload);
  writeJson(path.join(webDir, 'data/map.json'), payload);

  const assetsDir = path.join(webDir, 'assets');
  const esbuildResult = await esbuild.build({
    entryPoints: [BROWSER_ENTRY],
    bundle: true,
    format: 'esm',
    splitting: true,
    outdir: assetsDir,
    entryNames: 'engine',
    chunkNames: 'chunk-[name]-[hash]',
    metafile: true,
    minify: true,
    legalComments: 'none',
    sourcemap: false,
    target: ['chrome100', 'safari15'],
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [stripMapLibreControlSvgsPlugin(), externalFontPlaceholderPlugin()],
    logLevel: 'silent',
  });

  /* Version split chunks in topological order (dependencies before entry) and
   * rewrite relative ./chunk-*.js specifiers before hashing engine.js. */
  const renamedJs = versionSplitJsBundles(assetsDir, esbuildResult.metafile);

  /* Copy the offline subsetted serif webfont into assets/ with a content hash
   * and wire its relative URL into engine.css before fingerprinting the CSS. */
  const fontSource = path.resolve(ENGINE_DIR, 'browser/fonts/noto-serif-sc-sub.woff2');
  if (!fs.existsSync(fontSource)) {
    throw new Error(`missing bundled webfont: ${fontSource}`);
  }
  fs.copyFileSync(fontSource, path.join(assetsDir, 'noto-serif-sc.woff2'));
  const fontAsset = versionAsset(webDir, 'noto-serif-sc.woff2');
  const fontCssUrl = `./${path.basename(fontAsset)}`;
  const cssPath = path.join(assetsDir, 'engine.css');
  if (!fs.existsSync(cssPath)) {
    throw new Error('esbuild did not emit assets/engine.css');
  }
  const cssRaw = fs.readFileSync(cssPath, 'utf8');
  if (!cssRaw.includes('__ATLAS_SERIF_FONT_URL__')) {
    throw new Error('assets/engine.css is missing __ATLAS_SERIF_FONT_URL__ placeholder');
  }
  fs.writeFileSync(cssPath, cssRaw.replaceAll('__ATLAS_SERIF_FONT_URL__', fontCssUrl), 'utf8');

  /* MapLibre GL JS spawns its worker relative to the bundled engine URL
   * (new URL('./maplibre-gl-worker.mjs', import.meta.url)); ship the worker
   * beside engine.js so the page stays fully local/offline. */
  const require = createRequire(import.meta.url);
  const workerSource = require.resolve('maplibre-gl/dist/maplibre-gl-worker.mjs');
  const workerCode = fs.readFileSync(workerSource, 'utf8')
    .replace(/\r?\n?\/\/# sourceMappingURL=[^\r\n]*\s*$/, '\n');
  fs.writeFileSync(path.join(assetsDir, 'maplibre-gl-worker.mjs'), workerCode, 'utf8');

  /* Classic worker script that installs the projection handler for the
   * registered Equirectangular / Equal-area CRSs (loaded with
   * `importScriptInWorkers` before map creation). */
  await esbuild.build({
    entryPoints: [path.resolve(ENGINE_DIR, 'browser/projection-worker.js')],
    bundle: true,
    format: 'iife',
    outfile: path.join(assetsDir, 'atlas-projection-worker.js'),
    minify: true,
    legalComments: 'none',
    sourcemap: false,
    target: ['chrome100', 'safari15'],
    logLevel: 'silent',
  });

  const assets = {
    js: `./assets/${renamedJs.get('engine.js')}`,
    css: versionAsset(webDir, 'engine.css'),
    font: fontAsset,
    workers: {
      map: versionAsset(webDir, 'maplibre-gl-worker.mjs'),
      projection: versionAsset(webDir, 'atlas-projection-worker.js'),
    },
  };
  fs.writeFileSync(path.join(webDir, 'index.html'), renderHtml(spec, theme, assets), 'utf8');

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
