import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const BIN = path.join(ENGINE_ROOT, 'bin/atlas.mjs');
const SKILL_BIN = path.join(REPO_ROOT, 'skills/map-atlas/scripts/atlas.mjs');
const SAMPLE = path.join(ENGINE_ROOT, 'specs/examples/countries-population.spec.json');

function cli(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
}

test('init creates a map project from a template and refuses non-empty dirs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-init-'));
  const target = path.join(dir, 'my-map');
  const init = cli(['init', target, '--template', 'oceanhub-opportunity-pilot']);
  assert.equal(init.status, 0, init.stderr);
  assert.ok(fs.existsSync(path.join(target, 'map.spec.json')));
  assert.ok(fs.existsSync(path.join(target, 'README.md')));
  const spec = JSON.parse(fs.readFileSync(path.join(target, 'map.spec.json'), 'utf8'));
  assert.equal(spec.id, 'oceanhub-opportunity-pilot');

  const validate = cli(['validate', path.join(target, 'map.spec.json')]);
  assert.equal(validate.status, 0, validate.stderr + validate.stdout);

  const again = cli(['init', target]);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /not empty/);

  const unknown = cli(['init', path.join(dir, 'other'), '--template', 'does-not-exist']);
  assert.equal(unknown.status, 2);
});

test('init + validate + build work from a blank folder with the skill launcher', () => {
  const blank = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-blank-'));
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-blank-out-'));
  const init = spawnSync(process.execPath, [SKILL_BIN, 'init', blank, '--template', 'starter'], {
    cwd: blank,
    encoding: 'utf8',
  });
  assert.equal(init.status, 0, init.stderr);
  const specPath = path.join(blank, 'map.spec.json');
  const validate = spawnSync(process.execPath, [SKILL_BIN, 'validate', specPath], {
    cwd: blank,
    encoding: 'utf8',
  });
  assert.equal(validate.status, 0, validate.stderr + validate.stdout);
  const build = spawnSync(process.execPath, [SKILL_BIN, 'build', specPath, '--out', outRoot], {
    cwd: blank,
    encoding: 'utf8',
  });
  assert.equal(build.status, 0, build.stderr + build.stdout);
  assert.ok(fs.existsSync(path.join(outRoot, 'countries-population-demo/web/index.html')));
  assert.ok(fs.existsSync(path.join(outRoot, 'countries-population-demo/web/data/map.json')));
});

test('add-data copies, checksums and registers a local GeoJSON dataset', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-adddata-'));
  const dataDir = path.join(root, 'atlas-data');
  fs.mkdirSync(dataDir, { recursive: true });
  const input = path.join(root, 'points.geojson');
  fs.writeFileSync(
    input,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', id: 'p1', geometry: { type: 'Point', coordinates: [10, 20] }, properties: { name: 'A', value: 1.5 } },
        { type: 'Feature', id: 'p2', geometry: { type: 'Point', coordinates: [11, 21] }, properties: { name: 'B', value: 3 } },
      ],
    }),
    'utf8'
  );
  const common = [
    'add-data',
    input,
    '--root',
    root,
    '--id',
    'fixture-points',
    '--title',
    'Fixture points',
    '--publisher',
    'Test publisher',
    '--source-url',
    'https://example.org/data',
    '--license',
    'CC0',
    '--license-url',
    'https://example.org/license',
    '--attribution',
    'Fixture attribution',
    '--version',
    '2026-12-18',
    '--feature-id-field',
    'id',
    '--redistributable',
    'true',
  ];
  const added = cli(common);
  assert.equal(added.status, 0, added.stderr);
  const registry = JSON.parse(fs.readFileSync(path.join(dataDir, 'registry.json'), 'utf8'));
  assert.equal(registry.datasets.length, 1);
  const entry = registry.datasets[0];
  assert.equal(entry.id, 'fixture-points');
  assert.deepEqual(entry.geometryTypes, ['Point']);
  assert.equal(entry.fields.name.type, 'string');
  assert.equal(entry.fields.value.type, 'number');
  assert.equal(entry.license.redistributable, true);
  assert.match(entry.checksum.value, /^[a-f0-9]{64}$/);
  assert.ok(fs.existsSync(path.join(root, entry.path)));

  const listed = cli(['list-datasets', '--data-root', dataDir, '--json']);
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(JSON.parse(listed.stdout).datasets[0].id, 'fixture-points');

  const duplicate = cli(common);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /already exists/);

  const forced = cli([...common, '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  const after = JSON.parse(fs.readFileSync(path.join(dataDir, 'registry.json'), 'utf8'));
  assert.equal(after.datasets.length, 1);
});

test('existing sample and invalid failure paths stay deterministic', () => {
  const pass = cli(['validate', SAMPLE, '--json']);
  assert.equal(pass.status, 0);
  assert.equal(JSON.parse(pass.stdout).ok, true);
  const fail = cli(['validate', path.join(ENGINE_ROOT, 'specs/invalid/missing-field.spec.json')]);
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /DATASET_FIELD_MISSING/);
});
