import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preparePolygons } from '../src/engine/recipes/polygons.mjs';
import { prepareLines } from '../src/engine/recipes/lines.mjs';
import { prepareSymbols } from '../src/engine/recipes/symbols.mjs';
import { prepareLabels } from '../src/engine/recipes/labels.mjs';
import { buildSpec } from '../src/engine/build.mjs';
import { validateSpecFile } from '../src/spec/validator.mjs';
import { resolveTheme } from '../src/engine/themes.mjs';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const PILOT_GEOTHERMAL = path.join(ENGINE_ROOT, 'specs/pilots/europe-geothermal.spec.json');
const PILOT_TZ = path.join(ENGINE_ROOT, 'specs/pilots/europe-tz.spec.json');
const PILOT_CEE = path.join(ENGINE_ROOT, 'specs/pilots/cee-ukraine-energy.spec.json');

const theme = resolveTheme('silk');

function polygonFeature(id, props) {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
    properties: props,
  };
}

test('polygons groups by category, falls back for unknown categories and builds legend', () => {
  const dataset = {
    type: 'FeatureCollection',
    features: [
      polygonFeature('a', { cat: 'basin' }),
      polygonFeature('b', { cat: 'block' }),
      polygonFeature('c', { cat: 'other' }),
      polygonFeature('d', {}),
    ],
  };
  const plan = preparePolygons({
    dataset,
    params: {
      categoryField: 'cat',
      categories: {
        basin: { label: '盆地', color: '#111111', fillOpacity: 0.5 },
        block: { label: '区块', color: '#222222', strokeDash: [4, 2] },
      },
    },
    theme,
    layerTitle: '面',
  });
  assert.equal(plan.features.features.length, 4);
  assert.equal(plan.features.features.find((f) => f.id === 'a').properties.__atlas_cat, 'basin');
  assert.equal(plan.features.features.find((f) => f.id === 'c').properties.__atlas_cat, 'other');
  assert.equal(plan.render.groups.length, 4);
  assert.equal(plan.render.groups.find((g) => g.key === 'block').dash[0], 4);
  assert.equal(plan.legend.items.length, 4);
  assert.equal(plan.stats.missingCategory, 1);
});

test('lines and symbols expose category groups and legend shapes', () => {
  const linePlan = prepareLines({
    dataset: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: { kind: 'corridor' },
        },
      ],
    },
    params: {
      categoryField: 'kind',
      categories: { corridor: { label: '主干管廊', color: '#334e68', width: 2.5, dash: [6, 3] } },
    },
    theme,
    layerTitle: '管线',
  });
  assert.equal(linePlan.render.groups[0].key, 'corridor');
  assert.equal(linePlan.legend.items[0].shape, 'line');
  assert.deepEqual(linePlan.legend.items[0].dash, [6, 3]);

  const symbolPlan = prepareSymbols({
    dataset: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [10, 20] }, properties: { kind: 'block' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [11, 21] }, properties: { kind: 'field' } },
      ],
    },
    params: {
      categoryField: 'kind',
      categories: {
        block: { label: '3D 区块', color: '#2e7d54', shape: 'diamond', sizePx: 12 },
        field: { label: '油气田', color: '#a33327', shape: 'circle', sizePx: 7 },
      },
    },
    theme,
    layerTitle: '点',
  });
  assert.equal(symbolPlan.render.groups.length, 2);
  assert.equal(symbolPlan.legend.items[0].shape, 'diamond');
  assert.equal(symbolPlan.legend.items[0].size, 12);
  assert.equal(symbolPlan.render.groups.find((g) => g.key === 'field').sizePx, 7);
});

test('labels resolve anchor, displaced label position, leader flag and safe tone', () => {
  const plan = prepareLabels({
    dataset: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10, 50] },
          properties: {
            text: 'Callout',
            sub: 'Sub',
            tone: 'blue',
            size: 'md',
            leader: true,
            label_lon: 12,
            label_lat: 51,
          },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [11, 51] },
          properties: { text: 'Country', tone: 'pl@in;', size: 'huge' },
        },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [11, 51] }, properties: { text: '   ' } },
      ],
    },
    params: {
      textField: 'text',
      subField: 'sub',
      toneField: 'tone',
      sizeField: 'size',
      leaderField: 'leader',
      labelLonField: 'label_lon',
      labelLatField: 'label_lat',
    },
  });
  assert.equal(plan.labels.length, 2);
  assert.equal(plan.stats.skipped, 1);
  const [callout, plain] = plan.labels;
  assert.deepEqual(callout.position, [10, 50]);
  assert.deepEqual(callout.labelPosition, [12, 51]);
  assert.equal(callout.leader, true);
  assert.equal(callout.tone, 'blue');
  assert.deepEqual(plain.labelPosition, [11, 51]);
  assert.equal(plain.leader, false);
  assert.equal(plain.tone, 'note');
  assert.equal(plain.size, 'sm');
});

test('the three Europe pilots validate and build as composable layer stacks', async () => {
  for (const specPath of [PILOT_GEOTHERMAL, PILOT_TZ, PILOT_CEE]) {
    const result = validateSpecFile(specPath);
    assert.equal(result.ok, true, `${specPath}: ${JSON.stringify(result.errors)}`);
  }
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-europe-stack-'));
  const geo = await buildSpec(PILOT_GEOTHERMAL, { outRoot });
  assert.equal(geo.ok, true);
  const payload = JSON.parse(fs.readFileSync(path.join(geo.webDir, 'data/map.json'), 'utf8'));
  assert.deepEqual(
    payload.layers.map((layer) => layer.recipe),
    ['raster', 'polygons', 'lines', 'polygons', 'symbols', 'labels']
  );
  const raster = payload.layers.find((layer) => layer.id === 'heatflow');
  // Raster corners are pixel-edge bounds (half a 2′ cell outside the grid centres)
  // because every raster is pre-warped to Web Mercator row spacing.
  const expected = [-14.016666666666667, 33.983333333333334, 42.016666666666666, 65.01666666666667];
  raster.render.bounds.forEach((value, index) => {
    assert.ok(Math.abs(value - expected[index]) < 1e-9, `heatflow bound ${index}: ${value}`);
  });
  assert.ok(fs.existsSync(path.join(geo.webDir, 'data', path.basename(raster.render.image))));
  assert.ok(raster.toggleable);
  assert.equal(payload.layers.find((layer) => layer.id === 'sites').render.groups.length, 3);
  assert.equal(payload.layers.find((layer) => layer.id === 'labels').data.labels.length, 21);

  const cee = await buildSpec(PILOT_CEE, { outRoot });
  const ceePayload = JSON.parse(fs.readFileSync(path.join(cee.webDir, 'data/map.json'), 'utf8'));
  assert.deepEqual(
    ceePayload.layers.map((layer) => layer.recipe),
    ['polygons', 'lines', 'polygons', 'lines', 'symbols', 'labels']
  );
  assert.equal(ceePayload.layers.find((layer) => layer.id === 'basins').render.groups.length, 6);
  assert.equal(ceePayload.layers.find((layer) => layer.id === 'points').render.groups.length, 3);
  assert.equal(ceePayload.layers.find((layer) => layer.id === 'labels').layerLegend.items.length, 0);

  const tz = await buildSpec(PILOT_TZ, { outRoot });
  const tzPayload = JSON.parse(fs.readFileSync(path.join(tz.webDir, 'data/map.json'), 'utf8'));
  assert.equal(tzPayload.layers.find((layer) => layer.id === 'shallow').stats.features, 614);
  assert.equal(tzPayload.layers.find((layer) => layer.id === 'tz-projects').render.groups.length, 3);
});

test('raster datasets cannot be used by vector recipes and bad raster bounds are rejected', () => {
  const spec = JSON.parse(fs.readFileSync(PILOT_GEOTHERMAL, 'utf8'));
  spec.id = 'bad-raster-recipe';
  spec.layers[0].recipe = 'choropleth';
  spec.layers[0].params = { valueField: 'q', scale: { type: 'equal', classes: 2, scheme: 'mineral-green' } };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-bad-raster-'));
  const specPath = path.join(tmp, 'bad.spec.json');
  fs.writeFileSync(specPath, JSON.stringify(spec));
  const result = validateSpecFile(specPath, { root: REPO_ROOT });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.code === 'LAYER_DATASET_FORMAT'), JSON.stringify(result.errors));
});

const WORLD_TZ = path.join(ENGINE_ROOT, 'specs/examples/world-tz-overlay.spec.json');

test('reusable layer registry exposes thematic core layers and global TZ layers', async () => {
  const { loadLayers, resolveSpecLayers } = await import('../src/layers.mjs');
  const layers = loadLayers();
  assert.equal(layers.ok, true, JSON.stringify(layers.errors));
  for (const id of [
    'geothermal-heatflow',
    'geothermal-basins',
    'geothermal-sites',
    'tz-bathymetry-world',
    'tz-shallow-world',
    'tz-projects-world',
    'cee-basins',
    'cee-pipelines',
    'cee-points',
    'oceanhub-opportunity-countries',
    'me-market-score',
  ]) {
    assert.ok(layers.byId.has(id), `missing reusable layer package ${id}`);
  }
  assert.equal(layers.byId.get('tz-projects-world').scope, 'global');
  assert.equal(layers.byId.get('geothermal-heatflow').scope, 'europe');
  const spec = {
    layers: [
      { use: 'geothermal-heatflow', id: 'geo' },
      { use: 'tz-projects-world' },
      { use: 'cee-points', id: 'pts', params: { categoryField: 'category' } },
    ],
  };
  const resolved = resolveSpecLayers(spec);
  assert.equal(resolved.errors.length, 0);
  assert.equal(resolved.layers[0].id, 'geo');
  assert.equal(resolved.layers[0].recipe, 'raster');
  assert.equal(resolved.layers[1].id, 'tz-projects-world');
  assert.equal(resolved.layers[1].data.dataset, 'world-tz-projects');
  assert.equal(resolved.layers[2].id, 'pts');
  assert.equal(resolved.layers[2].data.dataset, 'cee-points');
  assert.equal(spec.layers[0].recipe, undefined, 'resolver must not mutate the source spec');
});

test('every map spec must declare zh/en i18n and translate title/labels in payload', async () => {
  const spec = JSON.parse(fs.readFileSync(PILOT_GEOTHERMAL, 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-i18n-'));
  const write = (name, value) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, JSON.stringify(value));
    return p;
  };
  const noI18n = { ...spec };
  delete noI18n.i18n;
  const missing = validateSpecFile(write('no-i18n.spec.json', noI18n), { root: REPO_ROOT });
  assert.equal(missing.ok, false);
  const onlyZh = { ...spec, i18n: { default: 'zh', locales: ['zh'] } };
  const badLocales = validateSpecFile(write('only-zh.spec.json', onlyZh), { root: REPO_ROOT });
  assert.equal(badLocales.ok, false);
  assert.ok(badLocales.errors.some((e) => e.code === 'I18N_LOCALES_REQUIRED' || e.code === 'SPEC_SCHEMA_ERROR'));

  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-i18n-build-'));
  const built = await buildSpec(PILOT_GEOTHERMAL, { outRoot });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.spec.i18n.default, 'zh');
  assert.deepEqual(payload.spec.i18n.locales, ['zh', 'en']);
  assert.equal(payload.spec.title.en, 'Europe Geothermal Resources & Projects');
  assert.equal(payload.layers.find((l) => l.id === 'heatflow').layerLegend.title.en, 'Surface heat flow (mW/m²)');
  const labels = payload.layers.find((l) => l.id === 'labels');
  assert.equal(labels.render.textField, 'text');
  const firstCallout = labels.data.labels.find((l) => l.leader);
  assert.ok(firstCallout.properties.text_en, 'label dataset must carry _en fields for runtime switching');
});

test('world TZ overlay example builds from global layer packages and combines across maps', async () => {
  const validation = validateSpecFile(WORLD_TZ);
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-world-tz-'));
  const built = await buildSpec(WORLD_TZ, { outRoot });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.deepEqual(payload.layers.map((l) => l.recipe), ['polygons', 'lines', 'raster', 'polygons', 'polygons']);
  assert.equal(payload.layers[2].render.bounds[0], -180.05);
  assert.equal(payload.layers[2].render.bounds[3], 84.05);
  assert.equal(payload.layers[3].stats.features, 683);
  assert.equal(payload.layers[4].stats.features, 44);
  assert.equal(payload.layers[4].render.groups.length, 3);

  // A map can overlay layers from different thematic maps in the same spec.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cross-stack-'));
  const cross = {
    specVersion: '0.1',
    id: 'cross-stack-fixture',
    i18n: { default: 'zh', locales: ['zh', 'en'] },
    title: 'Cross stack',
    view: { center: [10, 50], zoom: 4 },
    layers: [
      { use: 'geothermal-heatflow' },
      { use: 'tz-projects-europe', id: 'tz' },
      { use: 'cee-points', id: 'cee' },
    ],
    annotations: { source: 'fixture' },
    outputs: { web: { enabled: true } },
  };
  const crossPath = path.join(tmp, 'cross.spec.json');
  fs.writeFileSync(crossPath, JSON.stringify(cross));
  const crossValidation = validateSpecFile(crossPath, { root: REPO_ROOT });
  assert.equal(crossValidation.ok, true, JSON.stringify(crossValidation.errors));
  assert.deepEqual(crossValidation.summary.recipes, ['raster', 'polygons', 'symbols']);
  assert.deepEqual(crossValidation.summary.datasets, ['europe-heatflow', 'europe-tz-projects', 'cee-points']);
  assert.ok(crossValidation.summary.layers === 3);

  // Unknown package reference is a stable error.
  const bad = { ...cross, layers: [{ use: 'missing-layer-package' }] };
  const badPath = path.join(tmp, 'bad.spec.json');
  fs.writeFileSync(badPath, JSON.stringify(bad));
  const badResult = validateSpecFile(badPath, { root: REPO_ROOT });
  assert.equal(badResult.ok, false);
  assert.ok(badResult.errors.some((e) => e.code === 'LAYER_PACKAGE_NOT_FOUND'), JSON.stringify(badResult.errors));
});
