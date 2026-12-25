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
  const HASHED_DATA_RE = /\.[a-f0-9]{16}(?:\.[a-z0-9-]+)?\.(?:webp|json)$/;
  compareTree('coastal assets', path.join(built[plates[0]].webDir, 'assets'), path.join(coastalBase, 'assets'));

  const seenData = new Map();
  for (const id of plates) {
    const dataDir = path.join(built[id].webDir, 'data');
    for (const rel of listFiles(dataDir)) {
      if (!HASHED_DATA_RE.test(rel)) continue;
      const full = path.join(dataDir, rel);
      const bytes = fs.readFileSync(full);
      const entry = seenData.get(rel);
      if (entry) {
        if (!entry.bytes.equals(bytes)) problems.push(`coastal shared data: conflicting bytes for ${rel}`);
        entry.plates.add(id);
      } else {
        seenData.set(rel, { bytes, plates: new Set([id]) });
      }
    }
  }
  const sharedNames = [...seenData.entries()]
    .filter(([, entry]) => entry.plates.size >= 2)
    .map(([name]) => name)
    .sort();
  const sharedSet = new Set(sharedNames);
  const expectedSharedDir = path.join(scratch, 'expected-coastal-shared');
  fs.mkdirSync(expectedSharedDir, { recursive: true });
  for (const name of sharedNames) {
    fs.writeFileSync(path.join(expectedSharedDir, name), seenData.get(name).bytes);
  }
  compareTree('coastal shared data', expectedSharedDir, path.join(coastalBase, 'data/shared'));

  for (const id of plates) {
    const webDir = built[id].webDir;
    const plateDir = path.join(coastalBase, 'plates', id);
    const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8').replaceAll('./assets/', '../../assets/');
    const actualHtml = path.join(plateDir, 'index.html');
    if (!fs.existsSync(actualHtml) || !fs.readFileSync(actualHtml).equals(Buffer.from(html))) {
      problems.push(`${id}: out of date index.html`);
    }
    const expectedDataDir = path.join(scratch, `expected-data-${id}`);
    fs.mkdirSync(expectedDataDir, { recursive: true });
    for (const rel of listFiles(path.join(webDir, 'data'))) {
      if (sharedSet.has(rel)) continue;
      const src = path.join(webDir, 'data', rel);
      const dst = path.join(expectedDataDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (rel === 'map.json') {
        let manifest = fs.readFileSync(src, 'utf8');
        for (const sharedName of sharedNames) {
          manifest = manifest.replaceAll(`"./data/${sharedName}"`, `"../../data/shared/${sharedName}"`);
        }
        fs.writeFileSync(dst, manifest, 'utf8');
      } else {
        fs.copyFileSync(src, dst);
      }
    }
    compareTree(`${id} data`, expectedDataDir, path.join(plateDir, 'data'));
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
