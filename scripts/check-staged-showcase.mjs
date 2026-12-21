#!/usr/bin/env node
/*
 * Verify committed static showcase pages match the current engine build.
 * This catches the common drift where engine/spec/data changes are committed
 * without re-running the staging scripts for GitHub Pages.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSpec } from '../atlas-engine/src/engine/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-staged-check-'));
const problems = [];

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).replaceAll('\\', '/'));
  }
  return out.sort();
}

function sameBytes(a, b) {
  return fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
}

function compareTree(label, expectedDir, actualDir, { allowedExtraPrefixes = [], compareActual = true } = {}) {
  const expectedFiles = listFiles(expectedDir);
  const actualFiles = compareActual ? listFiles(actualDir) : [];
  for (const rel of expectedFiles) {
    const actual = path.join(actualDir, rel);
    if (!fs.existsSync(actual)) {
      problems.push(`${label}: missing ${rel}`);
      continue;
    }
    if (!fs.readFileSync(actual).equals(fs.readFileSync(path.join(expectedDir, rel)))) problems.push(`${label}: out of date ${rel}`);
  }
  const expectedSet = new Set(expectedFiles);
  for (const rel of actualFiles) {
    if (!expectedSet.has(rel) && !allowedExtraPrefixes.some(prefix => rel.startsWith(prefix))) {
      problems.push(`${label}: stale extra file ${rel}`);
    }
  }
}

try {
  const maps = [
    { id: 'global-oil-gas', key: 'pilots/global-oil-gas' },
  ];
  for (const map of maps) {
    const result = await buildSpec(path.join(ROOT, `atlas-engine/specs/${map.key}.spec.json`), { outRoot: scratch });
    compareTree(map.id, result.webDir, path.join(ROOT, map.id), { allowedExtraPrefixes: ['exports/', 'thumbs/'] });
  }

  const plates = ['coastal-china-overview', 'coastal-china-people', 'coastal-china-culture'];
  const built = {};
  for (const id of plates) {
    built[id] = await buildSpec(path.join(ROOT, `atlas-engine/specs/pilots/${id}.spec.json`), { outRoot: scratch });
  }
  const coastalBase = path.join(ROOT, 'coastal-cities/atlas');
  compareTree('coastal assets', path.join(built[plates[0]].webDir, 'assets'), path.join(coastalBase, 'assets'));
  for (const id of plates) {
    const webDir = built[id].webDir;
    const plateDir = path.join(coastalBase, 'plates', id);
    const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8').replaceAll('./assets/', '../../assets/');
    const actualHtml = path.join(plateDir, 'index.html');
    if (!fs.existsSync(actualHtml) || !fs.readFileSync(actualHtml).equals(Buffer.from(html))) {
      problems.push(`${id}: out of date index.html`);
    }
    compareTree(`${id} data`, path.join(webDir, 'data'), path.join(plateDir, 'data'));
    const extraTop = listFiles(plateDir).filter(rel => rel !== 'index.html' && !rel.startsWith('data/'));
    for (const rel of extraTop) problems.push(`${id}: stale extra file ${rel}`);
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (problems.length) {
  console.error('Staged showcase pages are out of date:');
  for (const problem of problems.slice(0, 40)) console.error('  ' + problem);
  if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
  console.error('Rebuild/export the staged specs and run stage_global_oil_gas.py / stage_coastal_atlas.py.');
  process.exit(1);
}
console.log('PASS staged showcase pages match the current engine build (4 maps)');
