import assert from 'node:assert/strict';
import test from 'node:test';
import {
  depthToNormalizedU,
  formatDepthLabel,
  parseCustomIsobaths,
  formatCustomIsobathsParam,
  extractIsobathGeoJson,
} from '../src/engine/browser/overlays/isobath-labels.js';
import {
  parseUserPolygonInput,
  computeGeoJsonAreaKm2,
  computeGeoJsonBounds,
} from '../src/engine/browser/overlays/user-polygons.js';
import {
  resolveSeascapeStyle,
  isSeascapeProjectionSupported,
} from '../src/engine/browser/overlays/seascape.js';
import { renderBathymetryPixelsCpu } from '../src/engine/browser/bathymetry-lut.js';
import { createStore, viewUrl } from '../src/engine/browser/state.js';
import {
  BATHYMETRY_SPEC,
  ensureBathymetryLayer,
  resetBathymetryErrors,
  removeBathymetryLayer,
} from '../../shared/bathymetry.js';

test('parseCustomIsobaths normalizes decimals, units, sorting and 10-level cap', () => {
  assert.deepEqual(parseCustomIsobaths('50, 12.5m, 5米, 12.5, 0, -3, 200.04'), [5, 12.5, 50, 200]);
  assert.equal(formatCustomIsobathsParam([50, 12.5, 5]), '5,12.5,50');
  assert.equal(formatDepthLabel(12.5), '12.5 m');
  assert.equal(formatDepthLabel(20), '20 m');
  const twelve = Array.from({ length: 12 }, (_, i) => (i + 1) * 10);
  assert.equal(parseCustomIsobaths(twelve).length, 10);
});

test('extractIsobathGeoJson traces accurate contours from synthetic bathymetry DEM', () => {
  const width = 40;
  const height = 40;
  const packed = new Uint8ClampedArray(width * height * 4);
  // Linear depth ramp from 0 m (west) to 100 m (east).
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const depthM = (x / (width - 1)) * 100;
      const u = Math.round(depthToNormalizedU(depthM) * 255);
      const o = (y * width + x) * 4;
      packed[o] = u;
      packed[o + 1] = 128;
      packed[o + 2] = 255;
      packed[o + 3] = 255;
    }
  }
  const decoded = { width, height, packed, isDem: true };
  const bounds = [10, 50, 20, 60];
  const fc = extractIsobathGeoJson(decoded, bounds, [25.5, 50], 'equirectangular');
  assert.equal(fc.type, 'FeatureCollection');
  assert.ok(fc.features.length >= 2, 'should extract both 25.5 m and 50 m contours');
  const f50 = fc.features.find((f) => f.properties.depth === 50);
  assert.ok(f50, '50 m contour present');
  assert.equal(f50.properties.label, '50 m');
  // 50 m sits at x = 0.5 of [10, 20] -> lon ~ 15.0°.
  const avgLon = f50.geometry.coordinates.reduce((s, p) => s + p[0], 0) / f50.geometry.coordinates.length;
  assert.ok(Math.abs(avgLon - 15.0) < 0.35, `expected lon ~ 15.0, got ${avgLon}`);
});

test('renderBathymetryPixelsCpu highlights custom isobath depths distinctly', () => {
  const width = 32;
  const height = 16;
  const packed = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const depthM = (x / (width - 1)) * 200;
      const u = Math.round(depthToNormalizedU(depthM) * 255);
      const o = (y * width + x) * 4;
      packed[o] = u;
      packed[o + 1] = 128;
      packed[o + 2] = 255;
      packed[o + 3] = 255;
    }
  }
  const decoded = { width, height, packed, isDem: true };
  const base = renderBathymetryPixelsCpu(decoded, 'ocean-dark', 0, []);
  const bold = renderBathymetryPixelsCpu(decoded, 'ocean-dark', 0, [75.5]);
  let diffPixels = 0;
  for (let i = 0; i < base.length; i += 4) {
    if (Math.abs(bold[i] - base[i]) + Math.abs(bold[i + 1] - base[i + 1]) + Math.abs(bold[i + 2] - base[i + 2]) > 25) {
      diffPixels += 1;
    }
  }
  assert.ok(diffPixels > 10, `expected bold highlight pixels around 75.5 m, got ${diffPixels}`);
});

test('parseUserPolygonInput supports GeoJSON, KML, WKT and coordinate lists with geodesic area', () => {
  // 1° x 1° equatorial square (~12,309 km²)
  const wkt = 'POLYGON((0 0, 1 0, 1 1, 0 1, 0 0))';
  const fromWkt = parseUserPolygonInput(wkt, 'Equatorial Block');
  assert.ok(fromWkt);
  assert.equal(fromWkt.format, 'wkt');
  assert.equal(fromWkt.polygonCount, 1);
  assert.ok(fromWkt.areaKm2 > 12000 && fromWkt.areaKm2 < 12600, `unexpected area: ${fromWkt.areaKm2}`);
  assert.deepEqual(computeGeoJsonBounds(fromWkt.data), [0, 0, 1, 1]);

  const kml = `<?xml version="1.0"?><kml><Document><Placemark><name>Block A</name>
    <Polygon><outerBoundaryIs><LinearRing><coordinates>113.8,22.1,0 114.2,22.1,0 114.2,22.4,0 113.8,22.4,0 113.8,22.1,0</coordinates></LinearRing></outerBoundaryIs></Polygon>
  </Placemark></Document></kml>`;
  const fromKml = parseUserPolygonInput(kml, 'block.kml');
  assert.ok(fromKml);
  assert.equal(fromKml.format, 'kml');
  assert.equal(fromKml.data.features[0].properties.name, 'Block A');
  assert.ok(computeGeoJsonAreaKm2(fromKml.data) > 1000);

  const coords = '113.8, 22.1\n114.2, 22.1\n114.2, 22.4\n113.8, 22.4';
  const fromCoords = parseUserPolygonInput(coords, 'Pasted');
  assert.ok(fromCoords);
  assert.equal(fromCoords.format, 'coords');
  assert.equal(fromCoords.data.features[0].geometry.coordinates[0].length, 5);

  const geojson = { type: 'Polygon', coordinates: [[[2, 55], [3, 55], [3, 56], [2, 56], [2, 55]]] };
  const fromGeo = parseUserPolygonInput(geojson, 'North Sea');
  assert.ok(fromGeo);
  assert.equal(fromGeo.polygonCount, 1);

  assert.equal(parseUserPolygonInput('not valid geometry'), null);
});

test('seascape style mapping, projection gating and state URL sync', () => {
  assert.deepEqual(resolveSeascapeStyle('ocean-dark'), { theme: 'dark', preset: 'ink-sea' });
  assert.deepEqual(resolveSeascapeStyle('blueprint'), { theme: 'dark', preset: 'blueprint' });
  assert.deepEqual(resolveSeascapeStyle('atlas-cool'), { theme: 'light', preset: 'shoal' });
  assert.equal(isSeascapeProjectionSupported('mercator'), true);
  assert.equal(isSeascapeProjectionSupported('globe'), true);
  assert.equal(isSeascapeProjectionSupported('equirectangular'), false);

  const defaults = {
    locale: 'zh', projection: 'mercator', style: 'neutral',
    northArrow: true, graticule: false, scaleBar: true, coordinates: false,
    seascape: false, isobaths: '',
  };
  const { state, dispatch } = createStore({
    ...defaults, locales: ['zh', 'en'], layerOrder: ['a'], visibility: { a: true },
  });
  dispatch('seascape', true);
  dispatch('isobaths', '5,12.5,50');
  const url = viewUrl('https://example.invalid/atlas/', state, defaults);
  assert.equal(url.searchParams.get('seascape'), '1');
  assert.equal(url.searchParams.get('isobaths'), '5,12.5,50');
});

test('seascape error degradation resets cleanly and removes error listener on cleanup', () => {
  const listeners = new Map();
  const sources = new Map();
  const layers = new Map();
  const mockMap = {
    on(evt, fn) {
      const arr = listeners.get(evt) || [];
      arr.push(fn);
      listeners.set(evt, arr);
    },
    off(evt, fn) {
      const arr = listeners.get(evt) || [];
      listeners.set(evt, arr.filter((x) => x !== fn));
    },
    addSource(id, def) { sources.set(id, def); },
    getSource(id) { return sources.get(id); },
    removeSource(id) { sources.delete(id); },
    addLayer(def) { layers.set(def.id, { ...def, layout: { ...(def.layout || {}) } }); },
    getLayer(id) { return layers.get(id); },
    removeLayer(id) { layers.delete(id); },
    setLayoutProperty(id, k, v) { if (layers.has(id)) layers.get(id).layout[k] = v; },
    setPaintProperty() {},
    moveLayer() {},
  };

  let fallbacks = 0;
  const first = ensureBathymetryLayer(mockMap, { visible: true, onFallback: () => { fallbacks += 1; } });
  assert.equal(first.active, true);
  assert.equal((listeners.get('error') || []).length, 1);

  for (let i = 0; i < 3; i += 1) {
    for (const fn of [...(listeners.get('error') || [])]) fn({ sourceId: BATHYMETRY_SPEC.demSourceId });
  }
  assert.equal(fallbacks, 1);
  assert.equal(layers.get(BATHYMETRY_SPEC.reliefLayerId).layout.visibility, 'none');

  resetBathymetryErrors(mockMap);
  const recovered = ensureBathymetryLayer(mockMap, { visible: true, onFallback: () => { fallbacks += 10; } });
  assert.equal(recovered.active, true);
  assert.equal(recovered.degraded, false);
  assert.equal(layers.get(BATHYMETRY_SPEC.reliefLayerId).layout.visibility, 'visible');

  // Re-triggering errors uses the latest onFallback reference, not the stale first closure.
  for (let i = 0; i < 3; i += 1) {
    for (const fn of [...(listeners.get('error') || [])]) fn({ sourceId: BATHYMETRY_SPEC.demSourceId });
  }
  assert.equal(fallbacks, 11);

  removeBathymetryLayer(mockMap);
  assert.equal((listeners.get('error') || []).length, 0);
  assert.equal(layers.size, 0);
  assert.equal(sources.size, 0);
});

test('user-polygon parser handles antimeridian area, unclosed KML, and does not mutate input', () => {
  const input = {
    type: 'Feature',
    properties: { name: 'Fiji Box' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[179.5, -0.5], [-179.5, -0.5], [-179.5, 0.5], [179.5, 0.5], [179.5, -0.5]]],
    },
  };
  const parsed = parseUserPolygonInput(input, 'Antimeridian');
  assert.ok(parsed);
  assert.equal(input.properties.__areaKm2, undefined);
  assert.ok(parsed.areaKm2 > 12000 && parsed.areaKm2 < 12600, `expected ~12309 km2, got ${parsed.areaKm2}`);

  // Crafted unclosed KML tags must finish instantaneously with null rather than ReDoS.
  const crafted = '<Placemark>' + '<Polygon><outerBoundaryIs><coordinates>'.repeat(40);
  const started = Date.now();
  assert.equal(parseUserPolygonInput(crafted, 'bad.kml'), null);
  assert.ok(Date.now() - started < 200);
});
