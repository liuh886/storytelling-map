import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadStyles, resolveParamTokens, resolveSpecTheme, tokenMap } from '../src/styles.mjs';
import { validateSpecFile } from '../src/spec/validator.mjs';
import { buildSpec } from '../src/engine/build.mjs';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const PILOT_GEO = path.join(ENGINE_ROOT, 'specs/pilots/europe-geothermal.spec.json');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

test('style registry exposes named map styles and stage catalog entries', () => {
  const styles = loadStyles();
  assert.equal(styles.ok, true, JSON.stringify(styles.errors));
  for (const id of ['silk', 'neutral', 'ocean-dark', 'ocean-light', 'atlas-warm', 'atlas-coast']) {
    const style = styles.byId.get(id);
    assert.ok(style, `missing map style ${id}`);
    assert.equal(style.kind, 'map');
    assert.match(style.tokens.accent, /^#[0-9a-f]{6}$/i);
    assert.match(style.tokens.fontSerif, /Noto Serif SC/);
    assert.equal(style.basemap.mode, 'none');
  }
  assert.equal(styles.byId.get('atlas-warm').tokens.accent, '#1f6f8a');
  assert.equal(styles.byId.get('atlas-warm').tokens.land, '#f2ede1');
  assert.equal(styles.byId.get('atlas-coast').tokens.sea, '#dcebf1');
  assert.equal(styles.byId.get('ocean-dark').tokens.sea, '#07182a');
  const stage = styles.byId.get('silk-stage');
  assert.equal(stage.kind, 'stage');
  assert.equal(stage.renderer, 'living-atlas');
  assert.equal(stage.tokens.gold, '#a5761a');
  assert.equal(styles.byId.get('silk-slip').renderer, 'chongzhen');
});

test('resolveSpecTheme handles style strings, overrides and stage rejection', () => {
  const styles = loadStyles();
  const resolved = resolveSpecTheme({ style: 'atlas-warm' }, styles);
  assert.equal(resolved.errors.length, 0);
  assert.equal(resolved.name, 'atlas-warm');
  assert.equal(resolved.tokens.accent, '#1f6f8a');
  const overridden = resolveSpecTheme({ style: { preset: 'atlas-warm', overrides: { accent: '#a33327' } } }, styles);
  assert.equal(overridden.tokens.accent, '#a33327');
  assert.equal(overridden.tokens.land, '#f2ede1');
  const legacy = resolveSpecTheme({ theme: 'ocean-light' }, styles);
  assert.equal(legacy.name, 'ocean-light');
  assert.equal(legacy.tokens.accent, '#087f8c');
  const stage = resolveSpecTheme({ style: 'silk-stage' }, styles);
  assert.ok(stage.errors.some((e) => e.code === 'STYLE_NOT_RENDERABLE'));
  const missing = resolveSpecTheme({ style: 'no-such-style' }, styles);
  assert.ok(missing.errors.some((e) => e.code === 'STYLE_NOT_FOUND'));
});

test('token references resolve from the active style and can drive base layers', async () => {
  const map = tokenMap(loadStyles().byId.get('atlas-warm').tokens);
  assert.deepEqual(resolveParamTokens({ fillColor: '@land', strokeColor: '@boundary', nested: ['@muted'] }, map), {
    fillColor: '#f2ede1',
    strokeColor: '#8a9ca6',
    nested: ['#5c686e'],
  });
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-style-tokens-'));
  const built = await buildSpec(PILOT_GEO, { outRoot });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.theme.name, 'atlas-warm');
  assert.equal(payload.theme.tokens.land, '#f2ede1');
  const countries = payload.layers.find((l) => l.id === 'countries');
  assert.equal(countries.render.groups[0].color, '#f2ede1', 'countries fill should resolve @land');
  assert.equal(countries.render.groups[0].strokeColor, '#8a9ca6', 'countries stroke should resolve @boundary');
  const graticule = payload.layers.find((l) => l.id === 'graticule');
  assert.equal(graticule.render.groups[0].color, '#5c686e', 'graticule should resolve @muted');
});

test('style errors are reported and base layers recolor with a different style', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-style-validate-'));
  const base = {
    specVersion: '0.1',
    id: 'style-fixture',
    i18n: { default: 'zh', locales: ['zh', 'en'] },
    title: 'Style fixture',
    view: { center: [10, 50], zoom: 4 },
    layers: [
      {
        id: 'land',
        recipe: 'polygons',
        data: { dataset: 'europe-countries-50m' },
        params: { fillColor: '@land', fillOpacity: 1, strokeColor: '@boundary', strokeWidth: 0.6 },
      },
    ],
    annotations: { source: 'fixture' },
    outputs: { web: { enabled: true } },
  };
  const write = (name, spec) => {
    const p = path.join(tmp, name);
    writeJson(p, spec);
    return p;
  };
  const ok = validateSpecFile(write('ok.spec.json', { ...base, style: 'ocean-dark' }), { root: REPO_ROOT });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.summary.style, 'ocean-dark');

  const missing = validateSpecFile(write('missing.spec.json', { ...base, style: 'missing-style' }), { root: REPO_ROOT });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.code === 'STYLE_NOT_FOUND'));

  const stage = validateSpecFile(write('stage.spec.json', { ...base, style: 'silk-stage' }), { root: REPO_ROOT });
  assert.equal(stage.ok, false);
  assert.ok(stage.errors.some((e) => e.code === 'STYLE_NOT_RENDERABLE'));

  const badToken = validateSpecFile(
    write('token.spec.json', { ...base, style: 'atlas-warm', layers: [{ ...base.layers[0], params: { fillColor: '@nope' } }] }),
    { root: REPO_ROOT }
  );
  assert.equal(badToken.ok, false);
  assert.ok(badToken.errors.some((e) => e.code === 'STYLE_TOKEN_UNKNOWN'));

  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-style-recolor-'));
  const darkSpec = write('dark.spec.json', { ...base, style: 'ocean-dark' });
  const built = await buildSpec(darkSpec, { outRoot });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.theme.name, 'ocean-dark');
  assert.equal(payload.layers[0].render.groups[0].color, '#12283d', 'same base package recolors to ocean-dark land token');
  assert.equal(payload.layers[0].render.groups[0].strokeColor, '#34526c');
});

test('styleSwitcher embeds all map styles and token-bound layer variants', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-style-switcher-'));
  const spec = {
    specVersion: '0.1',
    id: 'style-switch-fixture',
    i18n: { default: 'zh', locales: ['zh', 'en'] },
    title: 'Style switch fixture',
    style: 'atlas-coast',
    styleSwitcher: true,
    view: { center: [10, 50], zoom: 4 },
    layers: [
      {
        id: 'land',
        recipe: 'polygons',
        data: { dataset: 'europe-countries-50m' },
        params: { fillColor: '@land', fillOpacity: 1, strokeColor: '@boundary', strokeWidth: 0.6 },
      },
    ],
    annotations: { source: 'fixture' },
    outputs: { web: { enabled: true } },
  };
  const specPath = path.join(tmp, 'switch.spec.json');
  writeJson(specPath, spec);
  const validation = validateSpecFile(specPath, { root: REPO_ROOT });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.equal(validation.summary.style, 'atlas-coast');

  const built = await buildSpec(specPath, { outRoot: path.join(tmp, 'out') });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.spec.styleSwitcher, true);
  assert.equal(payload.theme.defaultStyle, 'atlas-coast');
  assert.equal(payload.theme.options.length, 9);
  assert.equal(payload.theme.options[0].id, 'atlas-coast', 'default showcase style is listed first');
  for (const id of ['atlas-coast', 'atlas-warm', 'silk', 'neutral', 'blueprint', 'terrain', 'mono', 'ocean-dark', 'ocean-light']) {
    assert.ok(payload.theme.options.some((option) => option.id === id), `missing option ${id}`);
    assert.ok(payload.theme.options.find((option) => option.id === id).tokens.land, `missing tokens for ${id}`);
  }
  const variants = payload.layers[0].styleVariants;
  assert.equal(variants['atlas-coast'].render.groups[0].color, '#f2ede1');
  assert.equal(variants['ocean-dark'].render.groups[0].color, '#12283d');
  assert.equal(variants['atlas-warm'].render.groups[0].strokeColor, '#8a9ca6');
});

test('all specs embed basemap style options and honor view projection', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-map-chrome-'));
  const base = JSON.parse(fs.readFileSync(PILOT_GEO, 'utf8'));
  const spec = {
    ...base,
    id: 'projection-fixture',
    view: { ...base.view, projection: 'globe' },
  };
  delete spec.styleSwitcher;
  const specPath = path.join(tmp, 'projection.spec.json');
  writeJson(specPath, spec);
  const validation = validateSpecFile(specPath, { root: REPO_ROOT });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  const built = await buildSpec(specPath, { outRoot: path.join(tmp, 'out') });
  const payload = JSON.parse(fs.readFileSync(path.join(built.webDir, 'data/map.json'), 'utf8'));
  assert.equal(payload.spec.view.projection, 'globe');
  assert.equal(payload.spec.styleSwitcher, false);
  assert.equal(payload.theme.options.length, 9, 'basemap styles are available to the settings panel even without styleSwitcher');
  assert.ok(payload.layers.some((layer) => layer.styleVariants && Object.keys(layer.styleVariants).length === 9));
});
