import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareChoropleth } from '../src/engine/recipes/choropleth.mjs';
import { prepareBubbleCluster } from '../src/engine/recipes/bubble-cluster.mjs';
import { buildSpec } from '../src/engine/build.mjs';
import { resolveTheme, schemeColors, formatNumber } from '../src/engine/themes.mjs';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const SAMPLE = path.join(ENGINE_ROOT, 'specs/examples/countries-population.spec.json');
const PILOT_A = path.join(ENGINE_ROOT, 'specs/pilots/oceanhub-opportunity-pilot.spec.json');
const PILOT_B = path.join(ENGINE_ROOT, 'specs/pilots/me-market-225-pilot.spec.json');

function polygonFeature(id, value) {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
    properties: { id, value },
  };
}

test('theme resolver and sequential scheme pick expected class counts', () => {
  const theme = resolveTheme('ocean-dark');
  assert.equal(theme.name, 'ocean-dark');
  assert.match(theme.accent, /^#/);
  assert.equal(schemeColors('mineral-green', 5).length, 5);
  assert.equal(schemeColors('mineral-green', 5)[0], '#eef1e4');
  assert.equal(formatNumber(1397715000), '14亿');
});

test('choropleth computes quantile/threshold classes, missing values and legend', () => {
  const features = [1, 2, 3, 4, 5, 6, 7, 8].map((v) => polygonFeature(`f${v}`, v));
  features.push({ ...polygonFeature('missing', null), properties: { id: 'missing', value: null } });
  const dataset = { type: 'FeatureCollection', features };
  const theme = resolveTheme('neutral');
  const quantile = prepareChoropleth({
    dataset,
    params: { valueField: 'value', scale: { type: 'quantile', classes: 4, scheme: 'mineral-green', opacity: 0.8 } },
    theme,
  });
  assert.equal(quantile.features.features.length, 9);
  assert.equal(quantile.legend.items.length, 4);
  assert.equal(quantile.stats.missing, 1);
  assert.equal(quantile.legend.noDataColor, theme.noData);
  assert.deepEqual(quantile.stats.classCounts.reduce((a, b) => a + b, 0), 8);
  const threshold = prepareChoropleth({
    dataset: { type: 'FeatureCollection', features: [0, 1, 3].map((v) => polygonFeature(`t${v}`, v)) },
    params: {
      valueField: 'value',
      scale: { type: 'threshold', thresholds: [0, 1], colors: ['#111111', '#222222', '#333333'] },
    },
    theme,
  });
  assert.equal(threshold.legend.items.length, 3);
  assert.equal(threshold.features.features.find((f) => f.properties.value === 3).properties.__atlas_color, '#333333');
});

test('bubble-cluster skips invalid records and scales bubbles', () => {
  const dataset = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [10, 20] }, properties: { name: 'A', value: 10 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [11, 21] }, properties: { name: 'B', value: 40 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [12, 22] }, properties: { name: 'C', value: null } },
    ],
  };
  const plan = prepareBubbleCluster({
    dataset,
    params: { valueField: 'value', labelField: 'name', color: '#f59e0b', radiusScale: { min: 4, max: 20 } },
    theme: resolveTheme('ocean-dark'),
    layerTitle: 'points',
  });
  assert.equal(plan.points.length, 2);
  assert.equal(plan.stats.missingValue, 1);
  assert.ok(plan.points[0].radiusPx < plan.points[1].radiusPx);
  assert.equal(plan.legend.items.length, 3);
});

test('buildSpec produces a self-contained static web bundle for the sample spec', async () => {
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-build-sample-'));
  const result = await buildSpec(SAMPLE, { outRoot });
  assert.equal(result.ok, true);
  const files = ['index.html', 'data/map.json'];
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(result.webDir, file)), `missing ${file}`);
  }
  const html = fs.readFileSync(path.join(result.webDir, 'index.html'), 'utf8');
  const assets = [...html.matchAll(/\.\/assets\/[\w-]+\.[0-9a-f]{16}\.(?:m?js|css)/g)];
  assert.equal(assets.length, 4);
  for (const [url] of assets) assert.ok(fs.existsSync(path.join(result.webDir, url)), url);
  const payload = JSON.parse(fs.readFileSync(path.join(result.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.spec.id, 'countries-population-demo');
  assert.equal(payload.layers.length, 1);
  assert.equal(payload.layers[0].layerLegend.items.length, 5);
  assert.equal(payload.layers[0].stats.features, 177);
});

test('pilot A and pilot B build through the same engine and recipes', async () => {
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-build-pilots-'));
  const a = await buildSpec(PILOT_A, { outRoot });
  const b = await buildSpec(PILOT_B, { outRoot });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.basemap, 'none');
  assert.equal(b.basemap, 'pmtiles');
  const payloadA = JSON.parse(fs.readFileSync(path.join(a.webDir, 'data/map.json'), 'utf8'));
  const payloadB = JSON.parse(fs.readFileSync(path.join(b.webDir, 'data/map.json'), 'utf8'));
  for (const payload of [payloadA, payloadB]) {
    assert.deepEqual(payload.layers.map((l) => l.recipe), ['choropleth', 'bubble-cluster']);
    assert.ok(payload.layers.every((l) => l.layerLegend.items.length > 0));
  }
  assert.equal(payloadA.layers[0].stats.features, 29);
  assert.equal(payloadB.layers[0].stats.missing, 1);
  assert.ok(fs.existsSync(path.join(b.webDir, 'data/basemap.pmtiles')));
  assert.ok(fs.statSync(path.join(b.webDir, 'data/basemap.pmtiles')).size > 1_000_000);
});
