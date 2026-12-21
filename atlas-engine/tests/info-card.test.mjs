import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildSpec } from '../src/engine/build.mjs';
import { validateSpecFile } from '../src/spec/validator.mjs';
import { statValue } from '../src/engine/browser/cards/format.js';
import { fileURLToPath } from 'node:url';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COASTAL_SPEC = path.join(ENGINE_ROOT, 'specs/pilots/coastal-china-overview.spec.json');
const COASTAL_LAYOUT = path.join(ENGINE_ROOT, 'card-layouts/coastal-city.json');

test('card stats retain zero, localize and distinguish missing values', () => {
  const layout = JSON.parse(fs.readFileSync(new URL('../card-layouts/coastal-city.json', import.meta.url)));
  const stat = layout.stats[0];
  assert.equal(statValue({ population_wan: 0 }, stat, 'zh'), '0 万');
  assert.equal(statValue({ population_wan: 150 }, stat, 'en'), '1.5M');
  assert.equal(statValue({ population_wan: null }, stat, 'en'), '—');
  assert.equal(statValue({ name: '甲', name_en: 'A' }, { field: 'name' }, 'en'), 'A');
});

test('country profile is declarative, lazy and validates field names', async t => {
  const spec = JSON.parse(fs.readFileSync(new URL('../specs/examples/countries-population.spec.json', import.meta.url)));
  spec.infoCard = {
    dataset: 'ne-110m-countries', matchField: 'ADMIN', layers: ['population'],
    layout: { titleField: 'NAME', stats: [{ field: 'POP_EST', label: { zh: '人口', en: 'Population' } }] },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-info-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const file = path.join(dir, 'profile.spec.json');
  fs.writeFileSync(file, JSON.stringify(spec));
  const result = await buildSpec(file, { outRoot: dir });
  const load = name => JSON.parse(fs.readFileSync(path.join(result.webDir, name)));
  const card = load('data/map.json').infoCard;
  assert.deepEqual(card.layout, spec.infoCard.layout);
  assert.equal(card.entries[0].POP_EST, undefined);
  assert.ok(Number.isFinite(load(card.detailsUrl)[0].POP_EST));
  spec.infoCard.layout.stats[0].field = 'TYPO';
  fs.writeFileSync(file, JSON.stringify(spec));
  assert.ok(validateSpecFile(file).errors.some(e => e.code === 'CARD_FIELD_MISSING'));
});

test('coastal preset resolves its default layout and validates nested dossier columns', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-card-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = JSON.parse(fs.readFileSync(COASTAL_SPEC, 'utf8'));
  const presetFile = path.join(dir, 'preset.spec.json');
  fs.writeFileSync(presetFile, JSON.stringify(base));
  const presetResult = validateSpecFile(presetFile);
  assert.equal(presetResult.ok, true, JSON.stringify(presetResult.errors));

  const layout = JSON.parse(fs.readFileSync(COASTAL_LAYOUT, 'utf8'));
  layout.lists[0].columns[0].field = 'missing_column';
  layout.stories[0].body = 'missing_story';
  const broken = { ...base, infoCard: { dataset: 'coastal-china-dossiers', matchField: 'name', layout } };
  delete broken.cityCard;
  const brokenFile = path.join(dir, 'nested.spec.json');
  fs.writeFileSync(brokenFile, JSON.stringify(broken));
  const nested = validateSpecFile(brokenFile);
  assert.equal(nested.ok, false);
  const paths = nested.errors.filter(error => error.code === 'CARD_FIELD_MISSING').map(error => error.path);
  assert.ok(paths.includes('infoCard.layout.lists[0].columns[0].field'), JSON.stringify(nested.errors));
  assert.ok(paths.includes('infoCard.layout.stories[0].body'), JSON.stringify(nested.errors));

  const numericLayout = JSON.parse(fs.readFileSync(COASTAL_LAYOUT, 'utf8'));
  numericLayout.stats[0] = { ...numericLayout.stats[0], field: 'name', fallback: undefined };
  const numeric = { ...base, infoCard: { dataset: 'coastal-china-dossiers', matchField: 'name', layout: numericLayout } };
  delete numeric.cityCard;
  const numericFile = path.join(dir, 'numeric.spec.json');
  fs.writeFileSync(numericFile, JSON.stringify(numeric));
  const numericResult = validateSpecFile(numericFile);
  assert.ok(numericResult.errors.some(error => error.code === 'CARD_FIELD_NUMERIC_REQUIRED' && error.path.endsWith('stats[0].field')), JSON.stringify(numericResult.errors));

  const invalidFile = path.join(dir, 'invalid.spec.json');
  fs.writeFileSync(invalidFile, JSON.stringify({ ...broken, infoCard: { ...broken.infoCard, layout: { stats: 'bad' } } }));
  assert.ok(validateSpecFile(invalidFile).errors.some(error => error.code === 'SPEC_SCHEMA_ERROR'));
});
