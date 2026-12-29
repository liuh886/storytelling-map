import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitLayers, pruneProperties, slimGeoJsonCollection, encodeColumnarPoints } from '../src/engine/chunks.mjs';
import { restoreFeatures } from '../src/engine/browser/deferred.js';
import { isColumnarPayload, decodeColumnarPoints } from '../src/engine/browser/columnar.js';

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

test('compact output keeps layer.search fields even without tooltips', () => {
  const props = {
    name: 'China',
    name_zh: '中国',
    iso_a3: 'CHN',
    representative_status: 'Operating',
    status_note: 'ok',
    dropped_field: 'bye',
  };
  const layer = {
    recipe: 'polygons',
    search: {
      titleField: 'name_zh',
      idField: 'iso_a3',
      fields: ['name_zh', 'name', { field: 'representative_status' }],
      subtitleFields: [{ field: 'status_note' }],
    },
    data: { features: [{ properties: props }] },
  };
  pruneProperties(layer, null, ['zh', 'en']);
  const { dropped_field, ...expected } = props;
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

test('slimGeoJsonCollection rounds coords purely and drops only non-structural empty strings', () => {
  const input = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'f-1',
        geometry: {
          type: 'GeometryCollection',
          geometries: [
            { type: 'Point', coordinates: [-0.000001, 31.23456789] },
            { type: 'MultiPolygon', coordinates: [[[[116.1234567, 39.9876543], [116.5, 40.1]]]] },
          ],
        },
        properties: {
          id: '',
          keepMe: '',
          __atlas_cat: '',
          operator: '',
          zero: 0,
          flag: false,
          emptyVal: null,
          blankSpace: ' ',
          name: 'Shanghai',
        },
      },
    ],
  };
  const snapshot = structuredClone(input);
  const slimmed = slimGeoJsonCollection(input, {
    maxDecimals: 5,
    dropEmptyStrings: true,
    keepKeys: ['keepMe'],
  });
  assert.deepEqual(input, snapshot, 'input collection must not be mutated');
  assert.deepEqual(slimmed.features[0].id, 'f-1');
  assert.ok(Object.is(slimmed.features[0].geometry.geometries[0].coordinates[0], 0));
  assert.equal(slimmed.features[0].geometry.geometries[0].coordinates[1], 31.23457);
  assert.deepEqual(slimmed.features[0].geometry.geometries[1].coordinates[0][0][0], [116.12346, 39.98765]);
  assert.deepEqual(slimmed.features[0].properties, {
    id: '',
    keepMe: '',
    __atlas_cat: '',
    zero: 0,
    flag: false,
    emptyVal: null,
    blankSpace: ' ',
    name: 'Shanghai',
  });
  const untouched = slimGeoJsonCollection(input, { maxDecimals: null, dropEmptyStrings: false });
  assert.equal(untouched, input);
});

test('encodeColumnarPoints / decodeColumnarPoints round-trips losslessly with dict and alias encoding', () => {
  const cats = ['operating', 'development', 'discovered'];
  const features = Array.from({ length: 12 }, (_, i) => {
    const cat = cats[i % cats.length];
    const props = {
      name: `Site-${i}`,
      category: cat,
      __atlas_cat: cat,
      active: i % 2 === 0,
      capacity: i === 0 ? 0 : i === 1 ? null : (i % 3) * 10.5,
      note: i === 2 ? '' : 'ok',
    };
    if (i === 3) props.sparse = 'only-here';
    if (i === 4) props.sparse = null;
    if (i === 5) props.sparseOnly = 'present';
    if (i === 6) props.rawObj = { tag: i };
    return {
      type: 'Feature',
      id: `pt-${i}`,
      geometry: { type: 'Point', coordinates: [50 + i * 0.5, 20 + i * 0.25] },
      properties: props,
    };
  });
  const collection = { type: 'FeatureCollection', features };
  const encoded = encodeColumnarPoints(collection);
  assert.ok(isColumnarPayload(encoded));
  assert.equal(encoded.format, 'atlas-col-v1');
  assert.equal(encoded.n, 12);
  assert.equal(encoded.alias?.__atlas_cat, 'category');
  assert.ok(!Object.hasOwn(encoded.cols, '__atlas_cat'));
  assert.ok(Array.isArray(encoded.cols.category.dict));
  assert.ok(Array.isArray(encoded.cols.category.idx));
  assert.ok(Array.isArray(encoded.cols.active.dict));
  assert.ok(Array.isArray(encoded.cols.capacity.dict));
  assert.ok(Array.isArray(encoded.cols.name), 'high-cardinality column stays raw array');
  // Simulate JSON wire round-trip.
  const wire = JSON.parse(JSON.stringify(encoded));
  assert.ok(isColumnarPayload(wire));
  const decoded = decodeColumnarPoints(wire);
  assert.deepEqual(decoded, collection);
});

test('encodeColumnarPoints returns null for empty, non-Point, or 3D Point collections', () => {
  assert.equal(encodeColumnarPoints({ type: 'FeatureCollection', features: [] }), null);
  assert.equal(encodeColumnarPoints({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: {} }],
  }), null);
  assert.equal(encodeColumnarPoints({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0, 10] }, properties: {} }],
  }), null);
  assert.equal(encodeColumnarPoints({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', id: null, geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} }],
  }), null);
  assert.equal(isColumnarPayload({ type: 'FeatureCollection', features: [] }), false);
});

test('splitLayers writes columnar initialUrl for visible symbols >= 1000 points', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-chunks-col-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'data'));
  const makePoints = (count) => ({
    type: 'FeatureCollection',
    features: Array.from({ length: count }, (_, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [i % 180, (i % 60) - 30] },
      properties: {
        name: `Field-${i}`,
        category: i % 2 === 0 ? 'a' : 'b',
        __atlas_cat: i % 2 === 0 ? 'a' : 'b',
      },
    })),
  });
  const heavy = { id: 'oil-gas', visible: true, toggleable: true, recipe: 'symbols', data: makePoints(1000) };
  const light = { id: 'small', visible: true, toggleable: true, recipe: 'symbols', data: makePoints(10) };
  const originalHeavy = structuredClone(heavy.data);
  splitLayers(dir, [heavy, light]);
  assert.match(heavy.initialUrl, /^\.\/data\/[\w.-]+$/);
  assert.equal(heavy.encoding, 'atlas-col-v1');
  assert.equal(heavy.featureCount, 1000);
  assert.equal(Object.hasOwn(heavy, 'data'), false);
  const chunk = JSON.parse(fs.readFileSync(path.join(dir, heavy.initialUrl), 'utf8'));
  assert.ok(isColumnarPayload(chunk));
  assert.deepEqual(decodeColumnarPoints(chunk), originalHeavy);
  assert.equal(light.initialUrl, undefined);
  assert.equal(light.data.features.length, 10);
});
