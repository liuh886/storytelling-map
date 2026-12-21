import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createStore, parseStack, viewUrl } from '../src/engine/browser/state.js';
import { PROJECTIONS, RASTER_VARIANT_PROJECTIONS, supportsBasemap } from '../src/engine/browser/projections.js';
import { ICONS, UI_TEXT } from '../src/engine/browser/ui.js';

const defaults = { locale: 'zh', projection: 'mercator', style: 'neutral', northArrow: true,
  graticule: false, scaleBar: true, coordinates: false };
const initial = { ...defaults, locales: ['zh', 'en'], layerOrder: ['a', 'b'], visibility: { a: true, b: false } };

test('store snapshots are immutable and subscriptions detach', () => {
  const { state, getState, dispatch, subscribe } = createStore(initial);
  const before = getState();
  let calls = 0;
  const off = subscribe(() => { calls++; });
  dispatch('visibility', { id: 'a', visible: false });
  assert.equal(state.visibility.a, false);
  assert.equal(before.visibility.a, true);
  assert.throws(() => { state.visibility.a = true; }, TypeError);
  off();
  dispatch('locale', 'en');
  assert.equal(calls, 1);
  assert.equal(dispatch('layerOrder', ['a','a']), false);
  assert.equal(dispatch('layerOrder', ['a','unknown']), false);
  assert.equal(dispatch('visibility', { id: 'unknown', visible: true }), false);
});

test('shared layer stack round trips, default links stay short and stale links are ignored', () => {
  const url = 'https://example.invalid/atlas/?embed=1#map';
  assert.equal(viewUrl(url, initial, defaults).href, url);
  const state = { ...initial, layerOrder: ['b','a'], locale: 'en', northArrow: false };
  const shared = viewUrl(url, state, defaults, true);
  assert.equal(shared.searchParams.get('lang'), 'en');
  assert.equal(shared.searchParams.get('compass'), '0');
  assert.deepEqual(parseStack(shared.searchParams.get('layers'), initial.layerOrder),
    { ids: ['b','a'], visible: [false,true] });
  for (const value of ['a,a', 'a,x', '-b', '']) assert.equal(parseStack(value, initial.layerOrder), null);
});

test('projection manifest has unique ids, supported basemaps and invertible custom definitions', () => {
  assert.equal(new Set(PROJECTIONS.map(item => item.id)).size, PROJECTIONS.length);
  for (const item of PROJECTIONS) {
    assert.ok(supportsBasemap(item, 'none'));
    for (const locale of ['zh', 'en']) assert.equal(typeof UI_TEXT[locale][item.labelKey], 'string', `${item.id} ${locale} label`);
    assert.ok(ICONS[item.icon], `${item.id} icon ${item.icon}`);
    if (!item.definition) continue;
    assert.equal(supportsBasemap(item, 'pmtiles'), false);
    for (const point of [[0,0], [-45,35], [179,-75]]) {
      const back = item.projection.inverse(item.projection.forward(point));
      assert.ok(back.every((value, i) => Math.abs(value - point[i]) < 1e-8));
    }
  }
});

test('every raster registry entry carries projection variants required by the manifest', () => {
  const registry = JSON.parse(fs.readFileSync(new URL('../../atlas-data/registry.json', import.meta.url), 'utf8'));
  const rasters = registry.datasets.filter(entry => entry.format === 'raster');
  assert.ok(rasters.length > 0);
  for (const entry of rasters) {
    assert.deepEqual(Object.keys(entry.projectionVariants || {}).sort(), [...RASTER_VARIANT_PROJECTIONS].sort(), entry.id);
  }
});
