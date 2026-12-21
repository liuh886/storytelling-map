import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitLayers, pruneProperties } from '../src/engine/chunks.mjs';
import { restoreFeatures } from '../src/engine/browser/deferred.js';

test('deferred chunks preserve feature identities and only reuse identical ordered geometry', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-chunks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'data'));
  const layer = (id, xs) => ({
    id, visible: id === 'base', toggleable: true, recipe: 'symbols',
    data: { type: 'FeatureCollection', features: xs.map(x => ({
      type: 'Feature', id: id + x, properties: { id, x },
      geometry: { type: 'Point', coordinates: [x, 3] },
    })) },
  });
  const layers = [layer('base', [1, 2]), layer('copy', [1, 2]), layer('other', [2, 1])];
  const original = structuredClone(layers);
  splitLayers(dir, layers);
  const read = item => JSON.parse(fs.readFileSync(path.join(dir, item.dataUrl)));
  assert.equal(layers[1].geometryRef, 'base');
  assert.equal(layers[2].geometryRef, undefined);
  for (const i of [1, 2]) {
    assert.deepEqual(restoreFeatures(layers[i], read(layers[i]), [...layers].reverse()), original[i].data);
  }
  assert.throws(() => restoreFeatures(layers[1], read(layers[1]), []), /Invalid geometry/);
  assert.throws(() => restoreFeatures(layers[1], {}, layers), /Invalid layer/);
});

test('compact output keeps localized tooltips, lookup keys and render attributes', () => {
  const props = { town: '甲', town_en: 'A', label: 'A', code: 0, name: '甲', name_en: 'A',
    __atlas_color: '#000', __atlas_class: 0, __atlas_cat: 'hub', unused: 123 };
  const layer = { recipe: 'symbols', tooltip: [{ field: { zh: 'town', en: 'code' } }],
    data: { features: [{ properties: props }] } };
  pruneProperties(layer, { matchField: 'name' }, ['zh', 'en']);
  const { unused, ...expected } = props;
  assert.deepEqual(layer.data.features[0].properties, expected);
});

test('splitLayers only defers hidden toggleable vector layers and leaves graticule inline', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-chunks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'data'));
  const base = {
    id: 'base', visible: true, toggleable: true, recipe: 'lines',
    data: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }] },
  };
  const hidden = { ...structuredClone(base), id: 'hidden', visible: false };
  const nonToggle = { ...structuredClone(base), id: 'non-toggle', visible: false, toggleable: false };
  const graticule = { ...structuredClone(base), id: 'graticule', visible: false, role: 'graticule' };
  const raster = { ...structuredClone(base), id: 'raster', visible: false, recipe: 'raster' };
  const layers = [base, hidden, nonToggle, graticule, raster];
  splitLayers(dir, layers);
  assert.ok(hidden.dataUrl);
  assert.equal(hidden.featureCount, 1);
  assert.ok(!nonToggle.dataUrl);
  assert.ok(!graticule.dataUrl);
  assert.ok(!raster.dataUrl);
});
