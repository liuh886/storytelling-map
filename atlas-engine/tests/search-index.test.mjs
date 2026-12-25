import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateSpecFile } from '../src/spec/validator.mjs';
import { buildSpec } from '../src/engine/build.mjs';
import {
  normalizeSearchText,
  inferLayerSearchConfig,
  computeGeometryBounds,
  boundsCenter,
  resolveResultView,
  buildSearchIndex,
  querySearchIndex,
  parseFocusParam,
  formatFocusParam,
  findEntryByFocus,
} from '../src/engine/browser/search-index.js';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_SPEC = path.join(ENGINE_ROOT, 'specs/examples/countries-population.spec.json');

function makeGlobalEnergyDoc() {
  return {
    spec: {
      id: 'global-oil-gas',
      i18n: { default: 'zh', locales: ['zh', 'en'] },
    },
    layers: [
      {
        id: 'bathymetry',
        recipe: 'raster',
        title: { zh: '海底地形', en: 'Bathymetry' },
        data: null,
      },
      {
        id: 'graticule',
        recipe: 'lines',
        role: 'graticule',
        title: { zh: '经纬网', en: 'Graticule' },
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: [[0, -60], [0, 60]] },
              properties: { name: 'Prime Meridian' },
            },
          ],
        },
      },
      {
        id: 'labels',
        recipe: 'labels',
        title: { zh: '标注', en: 'Labels' },
        data: { labels: [{ text: 'Atlantic' }] },
      },
      {
        id: 'carbon-flows',
        recipe: 'lines',
        animation: { type: 'flow', particles: 2 },
        title: { zh: '碳流向', en: 'Carbon flows' },
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: [[116, 40], [-74, 40]] },
              properties: { name: 'China -> USA' },
            },
          ],
        },
      },
      {
        id: 'countries',
        recipe: 'polygons',
        title: { zh: '世界陆地', en: 'World land' },
        layerLegend: { items: [{ color: '#c8d2d8' }] },
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'Polygon',
                coordinates: [[[73, 18], [135, 18], [135, 53], [73, 53], [73, 18]]],
              },
              properties: { name: 'China', name_zh: '中国', iso_a3: 'CHN' },
            },
            {
              type: 'Feature',
              geometry: {
                type: 'Polygon',
                coordinates: [[[5, 58], [31, 58], [31, 71], [5, 71], [5, 58]]],
              },
              properties: { name: 'Norway', name_zh: '挪威', iso_a3: 'NOR' },
            },
          ],
        },
      },
      {
        id: 'oil-gas',
        recipe: 'symbols',
        title: { zh: '全球油气区块', en: 'Global oil & gas blocks' },
        render: {
          categoryField: 'category',
          groups: [
            { key: 'operating', color: '#e7b34c' },
            { key: 'inactive', color: '#9b8b70' },
          ],
        },
        tooltip: [
          { field: 'name', label: { zh: '油气区', en: 'Extraction area' } },
          { field: 'country', label: { zh: '国家', en: 'Country' } },
          { field: 'status', label: { zh: '状态', en: 'Status' } },
          { field: 'operator', label: { zh: '作业者', en: 'Operator' } },
          { field: 'capacity_mboe_y', label: { zh: '产能', en: 'Capacity' } },
        ],
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: 'og-1',
              geometry: { type: 'Point', coordinates: [2.2, 60.5] },
              properties: {
                name: 'Troll Field',
                country: 'Norway',
                status: 'operating',
                category: 'operating',
                __atlas_cat: 'operating',
                operator: 'Equinor ASA',
                capacity_mboe_y: 250,
                start_year: 1995,
              },
            },
            {
              type: 'Feature',
              id: 'og-2',
              geometry: { type: 'Point', coordinates: [120.5, 38.5] },
              properties: {
                name: 'China Offshore Alpha',
                country: 'China',
                status: 'operating',
                category: 'operating',
                __atlas_cat: 'operating',
                operator: 'CNOOC',
              },
            },
            {
              type: 'Feature',
              id: 'og-3',
              geometry: { type: 'Point', coordinates: [120.5, 38.5] },
              properties: {
                name: 'China Offshore Alpha',
                country: 'China',
                status: 'operating',
                category: 'operating',
                __atlas_cat: 'operating',
                operator: 'CNOOC',
              },
            },
          ],
        },
      },
      {
        id: 'geothermal',
        recipe: 'symbols',
        title: { zh: '全球地热项目', en: 'Global geothermal projects' },
        layerLegend: { items: [{ color: '#ff8f4c' }] },
        tooltip: ['name', 'country', 'status', 'capacity_mw', 'technology', 'operator'],
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [-21.3, 64.0] },
              properties: {
                name: 'Hellisheidi Power Station',
                country: 'Iceland',
                status: 'operating',
                capacity_mw: 303,
                technology: 'Flash steam',
                operator: 'ON Power',
              },
            },
          ],
        },
      },
      {
        id: 'ccs',
        recipe: 'symbols',
        title: { zh: '全球 CCS 项目', en: 'Global CCUS facilities' },
        layerLegend: { items: [{ color: '#48d6c9' }] },
        tooltip: ['name', 'country', 'status', 'capacity_mtpa', 'precision'],
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [4.9, 60.6] },
              properties: {
                name: 'Northern Lights',
                country: 'Norway',
                status: 'operating',
                capacity_mtpa: 1.5,
                precision: 'exact',
              },
            },
          ],
        },
      },
      {
        id: 'economy',
        recipe: 'choropleth',
        title: { zh: '沿海城市经济', en: 'Coastal city economy' },
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [121.55, 29.87] },
              properties: {
                name: '宁波',
                name_en: 'Ningbo',
                province: '浙江',
                province_en: 'Zhejiang',
                gdp_yi: 18147,
              },
            },
          ],
        },
      },
      {
        id: 'rivers',
        recipe: 'lines',
        title: { zh: '河流', en: 'Rivers' },
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: [[91, 33], [121, 31]] },
              properties: { name: 'Yangtze', name_zh: '长江', featurecla_zh: '河流' },
            },
          ],
        },
      },
    ],
  };
}

test('normalizeSearchText handles case, NFKC fullwidth, and punctuation separators', () => {
  assert.equal(normalizeSearchText('  EQUINOR — Norway (Offshore)  '), 'equinor norway offshore');
  assert.equal(normalizeSearchText('Ｎｏｒｗａｙ！Ａ＆Ｂ'), 'norway a b');
  assert.equal(normalizeSearchText('宁波·北仑（港）'), '宁波 北仑 港');
  assert.equal(normalizeSearchText('CO₂ / 2026-03'), 'co2 2026 03');
  assert.equal(normalizeSearchText(null), '');
  assert.equal(normalizeSearchText(undefined), '');
});

test('inferLayerSearchConfig skips raster/labels/graticule/flows unless explicitly enabled and assigns smart weights', () => {
  const doc = makeGlobalEnergyDoc();
  const byId = Object.fromEntries(doc.layers.map((layer) => [layer.id, layer]));

  assert.equal(inferLayerSearchConfig(byId.bathymetry), null);
  assert.equal(inferLayerSearchConfig(byId.graticule), null);
  assert.equal(inferLayerSearchConfig(byId.labels), null);
  assert.equal(inferLayerSearchConfig(byId['carbon-flows']), null);
  assert.ok(inferLayerSearchConfig({ ...byId.labels, search: { enabled: true, fields: ['text'] } }));
  assert.equal(inferLayerSearchConfig({ ...byId.ccs, search: { enabled: false } }), null);

  const oilGas = inferLayerSearchConfig(byId['oil-gas']);
  assert.equal(oilGas.layerWeight, 12);
  assert.equal(oilGas.titleField, 'name');
  assert.ok(oilGas.fields.some((f) => f.field === 'operator' && f.weight === 6));
  assert.ok(oilGas.fields.some((f) => f.field === 'country' && f.weight === 5));
  assert.ok(oilGas.fields.some((f) => f.field === 'status' && f.weight === 3));
  assert.ok(oilGas.subtitleFields.some((s) => s.field === 'operator'));
  assert.ok(!oilGas.subtitleFields.some((s) => s.field === 'name'));

  assert.equal(inferLayerSearchConfig(byId.geothermal).layerWeight, 18);
  assert.equal(inferLayerSearchConfig(byId.ccs).layerWeight, 18);
  assert.equal(inferLayerSearchConfig(byId.economy).layerWeight, 18);
  assert.equal(inferLayerSearchConfig(byId.countries).layerWeight, 8);
  assert.equal(inferLayerSearchConfig(byId.rivers).layerWeight, 4);
  assert.equal(inferLayerSearchConfig({ ...byId.rivers, search: { weight: 30 } }).layerWeight, 30);
});

test('multi-field, multi-token, semantic ranking, and exact deduplication work cleanly', () => {
  const doc = makeGlobalEnergyDoc();
  const index = buildSearchIndex(doc, { locale: 'zh', fallbackLocale: 'zh' });

  // Empty query returns counts and no items
  const empty = querySearchIndex(index, '   ');
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.perLayerCounts['oil-gas'], 3);
  assert.equal(empty.perLayerCounts.ccs, 1);

  // Multi-token AND query across operator + country
  const eq = querySearchIndex(index, 'equinor norway');
  assert.equal(eq.total, 1);
  assert.equal(eq.items[0].entry.title, 'Troll Field');
  assert.equal(eq.items[0].entry.color, '#e7b34c');

  // Operating status spans oil-gas, geothermal, and ccs; higher-weight layers rank ahead
  const op = querySearchIndex(index, 'operating');
  assert.ok(op.total >= 3);
  assert.equal(op.perLayerCounts.geothermal, 1);
  assert.equal(op.perLayerCounts.ccs, 1);
  assert.equal(op.perLayerCounts['oil-gas'], 3);
  // Deduplicated exact duplicate "China Offshore Alpha" collapses count to 2
  const dup = op.items.find((item) => item.entry.title === 'China Offshore Alpha');
  assert.equal(dup.duplicateCount, 2);
  // geothermal & ccs (weight 18) rank ahead of oil-gas (weight 12) on equal status match
  assert.ok(op.items[0].entry.layerId === 'ccs' || op.items[0].entry.layerId === 'geothermal');

  // Semantic ranking: countries "China" ranks ahead of oil field containing "China" (title localized to zh)
  const china = querySearchIndex(index, 'china');
  assert.equal(china.items[0].entry.layerId, 'countries');
  assert.equal(china.items[0].entry.title, '中国');

  // English locale displays English title
  const enIndex = buildSearchIndex(doc, { locale: 'en', fallbackLocale: 'zh' });
  const chinaEn = querySearchIndex(enIndex, 'china');
  assert.equal(chinaEn.items[0].entry.layerId, 'countries');
  assert.equal(chinaEn.items[0].entry.title, 'China');

  // CJK query
  const ningbo = querySearchIndex(index, '宁波');
  assert.equal(ningbo.total, 1);
  assert.equal(ningbo.items[0].entry.layerId, 'economy');

  // ISO code query
  const nor = querySearchIndex(index, 'NOR');
  assert.equal(nor.items[0].entry.layerId, 'countries');
  assert.equal(nor.items[0].entry.focusKey, 'NOR');

  // Layer filtering still reports full perLayerCounts
  const filtered = querySearchIndex(index, 'operating', { layerId: 'ccs' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].entry.layerId, 'ccs');
  assert.equal(filtered.perLayerCounts.geothermal, 1);
});

test('computeGeometryBounds and boundsCenter support all GeoJSON types and antimeridian crossing', () => {
  assert.deepEqual(computeGeometryBounds({ type: 'Point', coordinates: [12, 34] }), [12, 34, 12, 34]);
  assert.deepEqual(boundsCenter([12, 34, 12, 34]), [12, 34]);

  const multi = {
    type: 'GeometryCollection',
    geometries: [
      { type: 'MultiPoint', coordinates: [[10, -5], [20, 15]] },
      { type: 'MultiLineString', coordinates: [[[15, 0], [30, 10]]] },
      { type: 'MultiPolygon', coordinates: [[[[12, -2], [18, -2], [18, 25], [12, -2]]]] },
    ],
  };
  assert.deepEqual(computeGeometryBounds(multi), [10, -5, 30, 25]);
  assert.deepEqual(boundsCenter([10, -5, 30, 25]), [20, 10]);

  // Antimeridian crossing: [170, 10] to [-170, 20]
  const cross = {
    type: 'LineString',
    coordinates: [[170, 10], [-170, 20]],
  };
  const crossBounds = computeGeometryBounds(cross);
  assert.deepEqual(crossBounds, [170, 10, 190, 20]);
  assert.deepEqual(boundsCenter(crossBounds), [180, 15]);
  // Also handles east < west input form
  assert.deepEqual(boundsCenter([175, 0, -165, 10]), [-175, 5]);

  assert.equal(computeGeometryBounds({ type: 'Point', coordinates: [] }), null);
  assert.equal(boundsCenter(null), null);
});

test('resolveResultView applies auto threshold and explicit override precedence', () => {
  const sparse = { properties: { name: 'A', country: 'B', __atlas_cat: 'x', empty: '' } };
  const dense = { properties: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, __atlas_x: 9 } };

  assert.equal(resolveResultView(sparse, {}, null, false), 'tooltip');
  assert.equal(resolveResultView(sparse, {}, null, true), 'card');
  assert.equal(resolveResultView(dense, {}, null, false), 'card');

  // Spec override beats auto; layer override beats spec override
  assert.equal(resolveResultView(sparse, {}, { resultView: 'card' }, false), 'card');
  assert.equal(resolveResultView(dense, {}, { resultView: 'tooltip' }, true), 'tooltip');
  assert.equal(resolveResultView(sparse, { search: { resultView: 'card' } }, { resultView: 'tooltip' }, false), 'card');
  assert.equal(resolveResultView(dense, { search: { resultView: 'tooltip' } }, { resultView: 'card' }, true), 'tooltip');
});

test('parseFocusParam, formatFocusParam, and findEntryByFocus handle colons and fallbacks', () => {
  assert.equal(formatFocusParam('oil-gas', 'block:A:1'), 'oil-gas:block:A:1');
  assert.deepEqual(parseFocusParam('oil-gas:block:A:1'), { layerId: 'oil-gas', key: 'block:A:1' });
  assert.deepEqual(parseFocusParam('economy:%E5%AE%81%E6%B3%A2'), { layerId: 'economy', key: '宁波' });
  assert.deepEqual(parseFocusParam('oil-gas%3Ablock%3AA'), { layerId: 'oil-gas', key: 'block:A' });
  assert.equal(parseFocusParam('invalid-no-colon'), null);
  assert.equal(parseFocusParam(':missing-layer'), null);
  assert.equal(parseFocusParam('missing-key:'), null);

  const index = buildSearchIndex(makeGlobalEnergyDoc());
  assert.equal(findEntryByFocus(index, 'oil-gas', 'og-1')?.title, 'Troll Field');
  assert.equal(findEntryByFocus(index, 'countries', 'nor')?.title, '挪威');
  assert.equal(findEntryByFocus(index, 'countries', '中国')?.focusKey, 'CHN');
  assert.equal(findEntryByFocus(index, 'economy', 'ningbo')?.title, '宁波');
  assert.equal(findEntryByFocus(index, 'oil-gas', 'nonexistent'), null);

  // Duplicate focusKey disambiguation is deterministic
  const dupDoc = {
    layers: [
      {
        id: 'sites',
        recipe: 'symbols',
        data: {
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { name: 'Alpha' } },
            { type: 'Feature', geometry: { type: 'Point', coordinates: [2, 2] }, properties: { name: 'Alpha' } },
          ],
        },
      },
    ],
  };
  const dupIndex = buildSearchIndex(dupDoc);
  assert.deepEqual(dupIndex.entries.map((e) => e.focusKey), ['Alpha', 'Alpha#2']);
  assert.equal(findEntryByFocus(dupIndex, 'sites', 'Alpha#2')?.center[0], 2);
});

test('deferred layers are recorded and indexed cleanly via index.addLayer()', () => {
  const doc = {
    spec: { i18n: { default: 'zh', locales: ['zh', 'en'] } },
    layers: [
      {
        id: 'deferred-ccs',
        recipe: 'symbols',
        title: { zh: '延迟 CCS', en: 'Deferred CCS' },
        dataUrl: './data/ccs.json',
        featureCount: 1,
        data: { type: 'FeatureCollection', features: [] },
        tooltip: ['name', 'country'],
      },
      {
        id: 'bubbles',
        recipe: 'bubble-cluster',
        title: 'Bubbles',
        data: {
          points: [
            { id: 'b1', position: [10, 20], label: 'Hub Alpha', properties: { country: 'Germany' } },
          ],
        },
      },
    ],
  };
  const index = buildSearchIndex(doc);
  assert.equal(index.deferredLayers.length, 1);
  assert.equal(index.deferredLayers[0].id, 'deferred-ccs');
  assert.equal(querySearchIndex(index, 'hub alpha').total, 1);
  assert.equal(querySearchIndex(index, 'quest').total, 0);

  const loaded = {
    ...doc.layers[0],
    data: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'quest-1',
          geometry: { type: 'Point', coordinates: [-113.2, 53.7] },
          properties: { name: 'Quest CCS', country: 'Canada' },
        },
      ],
    },
  };
  assert.equal(index.addLayer(loaded), true);
  assert.equal(index.deferredLayers.length, 0);
  const res = querySearchIndex(index, 'quest');
  assert.equal(res.total, 1);
  assert.equal(res.items[0].entry.focusKey, 'quest-1');
});

test('map.spec schema validates valid and invalid search configuration', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-search-schema-'));
  try {
    const base = JSON.parse(fs.readFileSync(SAMPLE_SPEC, 'utf8'));

    // Valid spec + layer search config
    const validSpec = structuredClone(base);
    validSpec.search = {
      enabled: true,
      resultView: 'auto',
      placeholder: { zh: '搜索国家…', en: 'Search countries…' },
      maxResults: 20,
      deepLink: true,
    };
    validSpec.layers[0].search = {
      enabled: true,
      fields: ['name', { field: 'iso_a3', weight: 12 }],
      subtitleFields: ['region', { field: 'pop_est', label: { zh: '人口', en: 'Population' } }],
      resultView: 'card',
      titleField: 'name',
      idField: 'iso_a3',
      weight: 10,
      zoom: 4,
    };
    const validFile = path.join(dir, 'valid.spec.json');
    fs.writeFileSync(validFile, JSON.stringify(validSpec, null, 2));
    const ok = validateSpecFile(validFile);
    assert.equal(ok.ok, true, JSON.stringify(ok.errors, null, 2));

    // Invalid top-level search
    const badTop = structuredClone(base);
    badTop.search = { enabled: true, maxResults: 500, unknownKey: true };
    const badTopFile = path.join(dir, 'bad-top.spec.json');
    fs.writeFileSync(badTopFile, JSON.stringify(badTop, null, 2));
    const badTopRes = validateSpecFile(badTopFile);
    assert.equal(badTopRes.ok, false);
    assert.ok(badTopRes.errors.some((e) => e.code === 'SPEC_SCHEMA_ERROR'));

    // Invalid layer search
    const badLayer = structuredClone(base);
    badLayer.layers[0].search = { resultView: 'modal', zoom: 25, weight: -1 };
    const badLayerFile = path.join(dir, 'bad-layer.spec.json');
    fs.writeFileSync(badLayerFile, JSON.stringify(badLayer, null, 2));
    const badLayerRes = validateSpecFile(badLayerFile);
    assert.equal(badLayerRes.ok, false);
    assert.ok(badLayerRes.errors.some((e) => e.code === 'SPEC_SCHEMA_ERROR'));

    // buildSpec passes top-level and layer-level search configs through to map.json
    const built = await buildSpec(validFile, { outRoot: path.join(dir, 'out') });
    const mapJson = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
    assert.deepEqual(mapJson.spec.search, validSpec.search);
    assert.deepEqual(mapJson.layers[0].search, validSpec.layers[0].search);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
