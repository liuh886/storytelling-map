import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateSpecFile } from '../src/spec/validator.mjs';
import { loadRecipes } from '../src/recipes.mjs';
import { loadRegistry } from '../src/data/registry.mjs';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const SAMPLE = path.join(ENGINE_ROOT, 'specs/examples/countries-population.spec.json');
const INVALID_DIR = path.join(ENGINE_ROOT, 'specs/invalid');
const RECIPES_ROOT = path.join(REPO_ROOT, 'atlas-recipes');
const LAYERS_ROOT = path.join(REPO_ROOT, 'atlas-layers');
const BIN = path.join(ENGINE_ROOT, 'bin/atlas.mjs');

function codes(result) {
  return result.errors.map((error) => error.code);
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-validate-'));
}

function makeRegistryEntry(id, file, geometryTypes = ['Point']) {
  return {
    id,
    title: `Fixture ${id}`,
    format: 'geojson',
    path: file,
    crs: 'EPSG:4326',
    geometryTypes,
    source: { title: 'test', publisher: 'test', url: 'https://example.invalid/', accessedAt: '2026-12-18' },
    license: { name: 'CC0', url: 'https://example.invalid/license', attribution: 'Fixture', redistributable: true },
    version: 'test',
  };
}

function makeSpec(overrides = {}) {
  return {
    specVersion: '0.1',
    id: 'fixture-spec',
    i18n: { default: 'zh', locales: ['zh', 'en'] },
    title: 'Fixture spec',
    view: { center: [0, 0], zoom: 2 },
    basemap: { mode: 'none' },
    layers: [
      {
        id: 'layer',
        recipe: 'choropleth',
        data: { dataset: 'fixture-polygons' },
        params: { valueField: 'value', scale: { type: 'quantile', classes: 3, scheme: 'mineral-green' } },
      },
    ],
    annotations: { source: 'Fixture source' },
    outputs: { web: { enabled: true } },
    ...overrides,
  };
}

test('sample spec validates successfully', () => {
  const result = validateSpecFile(SAMPLE);
  assert.equal(result.ok, true, JSON.stringify(result.errors, null, 2));
  assert.deepEqual(result.errors, []);
  assert.equal(result.specId, 'countries-population-demo');
  assert.deepEqual(result.summary.datasets, ['ne-110m-countries']);
  assert.deepEqual(result.summary.recipes, ['choropleth']);
  assert.deepEqual(result.summary.outputs, ['web', 'png']);
});

test('invalid specs return stable error codes', () => {
  const cases = [
    ['missing-dataset.spec.json', 'DATASET_NOT_FOUND'],
    ['unknown-recipe.spec.json', 'RECIPE_NOT_FOUND'],
    ['missing-field.spec.json', 'DATASET_FIELD_MISSING'],
    ['missing-title.spec.json', 'SPEC_SCHEMA_ERROR'],
    ['bad-recipe-params.spec.json', 'RECIPE_PARAMS_INVALID'],
  ];
  for (const [file, code] of cases) {
    const result = validateSpecFile(path.join(INVALID_DIR, file));
    assert.equal(result.ok, false, `${file} should fail`);
    assert.ok(codes(result).includes(code), `${file} missing ${code}: ${codes(result)}`);
  }
});

test('recipe params errors carry precise nested paths', () => {
  const result = validateSpecFile(path.join(INVALID_DIR, 'bad-recipe-params.spec.json'));
  const paramErrors = result.errors.filter((error) => error.code === 'RECIPE_PARAMS_INVALID');
  assert.ok(paramErrors.some((error) => error.path === 'layers[0].params.scale.classes'), JSON.stringify(paramErrors, null, 2));
});

test('bubble-cluster accepts point fixtures and rejects non-point data without lat/lon fields', () => {
  const root = tempRoot();
  const points = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [10, 20] }, properties: { name: 'A', value: 5 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [11, 21] }, properties: { name: 'B', value: 9 } },
    ],
  };
  const polygons = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
        properties: { value: 1 },
      },
    ],
  };
  writeJson(path.join(root, 'atlas-data/datasets/points.geojson'), points);
  writeJson(path.join(root, 'atlas-data/datasets/polygons.geojson'), polygons);
  writeJson(path.join(root, 'atlas-data/registry.json'), {
    registryVersion: '0.1',
    datasets: [
      makeRegistryEntry('fixture-points', 'atlas-data/datasets/points.geojson', ['Point']),
      makeRegistryEntry('fixture-polygons', 'atlas-data/datasets/polygons.geojson', ['Polygon']),
    ],
  });

  const bubbleSpec = makeSpec({
    id: 'fixture-bubble',
    layers: [
      {
        id: 'bubbles',
        recipe: 'bubble-cluster',
        data: { dataset: 'fixture-points' },
        params: { valueField: 'value', labelField: 'name', color: '#a5761a' },
      },
    ],
  });
  writeJson(path.join(root, 'bubble.spec.json'), bubbleSpec);
  const okResult = validateSpecFile(path.join(root, 'bubble.spec.json'), {
    root,
    dataRoot: path.join(root, 'atlas-data'),
    recipesRoot: RECIPES_ROOT,
  });
  assert.equal(okResult.ok, true, JSON.stringify(okResult.errors, null, 2));

  const badSpec = makeSpec({
    id: 'fixture-bubble-bad',
    layers: [
      {
        id: 'bubbles',
        recipe: 'bubble-cluster',
        data: { dataset: 'fixture-polygons' },
        params: { valueField: 'value' },
      },
    ],
  });
  writeJson(path.join(root, 'bubble-bad.spec.json'), badSpec);
  const badResult = validateSpecFile(path.join(root, 'bubble-bad.spec.json'), {
    root,
    dataRoot: path.join(root, 'atlas-data'),
    recipesRoot: RECIPES_ROOT,
  });
  assert.equal(badResult.ok, false);
  assert.ok(codes(badResult).includes('LAYER_GEOMETRY_INCOMPATIBLE'), JSON.stringify(badResult.errors, null, 2));
});

test('dataset checksum mismatch and empty outputs are rejected', () => {
  const root = tempRoot();
  const datasetPath = path.join(REPO_ROOT, 'atlas-data/datasets/natural-earth-110m/countries.geojson');
  const entry = makeRegistryEntry('ne-110m-countries', datasetPath, ['Polygon', 'MultiPolygon']);
  entry.checksum = { algorithm: 'sha256', value: '0'.repeat(64) };
  writeJson(path.join(root, 'atlas-data/registry.json'), { registryVersion: '0.1', datasets: [entry] });
  const spec = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  spec.outputs = { web: { enabled: false }, png: { enabled: false }, office: { enabled: false } };
  writeJson(path.join(root, 'bad.spec.json'), spec);
  const result = validateSpecFile(path.join(root, 'bad.spec.json'), {
    root,
    dataRoot: path.join(root, 'atlas-data'),
    recipesRoot: RECIPES_ROOT,
    layersRoot: LAYERS_ROOT,
  });
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('DATASET_CHECKSUM_MISMATCH'));
  assert.ok(codes(result).includes('OUTPUT_NONE_ENABLED'));
});

test('threshold scale color count is validated semantically', () => {
  const root = tempRoot();
  const spec = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  spec.layers[0].params = {
    scale: {
      type: 'threshold',
      thresholds: [1000, 1000000],
      colors: ['#eae2cf', '#fff'],
    },
  };
  writeJson(path.join(root, 'threshold.spec.json'), spec);
  const result = validateSpecFile(path.join(root, 'threshold.spec.json'), { root, recipesRoot: RECIPES_ROOT, layersRoot: LAYERS_ROOT });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.code === 'RECIPE_PARAMS_INVALID' && error.path.endsWith('scale.colors')));
});

test('custom projection incompatible with pmtiles basemap is rejected before build', () => {
  const root = tempRoot();
  const spec = JSON.parse(fs.readFileSync(path.join(ENGINE_ROOT, 'specs/pilots/me-market-225-pilot.spec.json'), 'utf8'));
  spec.view.projection = 'equal-area';
  const file = path.join(root, 'pmtiles-projection.spec.json');
  writeJson(file, spec);
  const result = validateSpecFile(file);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.code === 'PROJECTION_BASEMAP_INCOMPATIBLE' && error.path === 'view.projection'), JSON.stringify(result.errors));
});

test('flow animation config is schema-validated on layers', () => {
  const root = tempRoot();
  const spec = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  spec.layers[0].animation = { type: 'flow', particles: 2, trail: 3, speed: 12, size: 2.5, opacity: 0.9 };
  const okFile = path.join(root, 'flow.spec.json');
  writeJson(okFile, spec);
  assert.equal(validateSpecFile(okFile).ok, true, JSON.stringify(validateSpecFile(okFile).errors));
  spec.layers[0].animation = { type: 'swirl', particles: 99 };
  const badFile = path.join(root, 'bad-flow.spec.json');
  writeJson(badFile, spec);
  assert.ok(codes(validateSpecFile(badFile)).includes('SPEC_SCHEMA_ERROR'));
});

test('registry and recipe loaders expose current foundation', () => {
  const registry = loadRegistry();
  assert.equal(registry.ok, true, JSON.stringify(registry.errors));
  assert.ok(registry.byId.has('ne-110m-countries'));
  const recipes = loadRecipes();
  assert.equal(recipes.ok, true, JSON.stringify(recipes.errors));
  assert.ok(recipes.byId.has('choropleth'));
  assert.ok(recipes.byId.has('bubble-cluster'));
});

test('CLI validate works for pass and fail paths in JSON mode', () => {
  const pass = spawnSync(process.execPath, [BIN, 'validate', SAMPLE, '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(pass.status, 0, pass.stderr);
  const passJson = JSON.parse(pass.stdout);
  assert.equal(passJson.ok, true);

  const fail = spawnSync(process.execPath, [BIN, 'validate', path.join(INVALID_DIR, 'missing-dataset.spec.json'), '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(fail.status, 1);
  const failJson = JSON.parse(fail.stdout);
  assert.equal(failJson.ok, false);
  assert.ok(failJson.errors.some((error) => error.code === 'DATASET_NOT_FOUND'));
});
