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
  assert.deepEqual(raster.render.bounds, [-14, 34, 42, 65]);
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
