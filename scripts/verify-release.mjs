#!/usr/bin/env node
/*
 * Map Atlas v1.0 release gate.
 *
 *   node scripts/verify-release.mjs           # full gate (unit + golden QA + regressions + static audit)
 *   node scripts/verify-release.mjs --quick   # engine tests + static audit only
 *
 * No root package.json is used so chongzhen CJS tests remain unaffected.
 * Static audit checks: registry files/size/sha256, required v1.0 artifacts,
 * internal links/assets in core pages, convergence markers and no remote
 * script/style/img assets in new (non-archive) pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUICK = process.argv.includes('--quick');
const NODE = process.execPath;
const PYTHON = process.env.PYTHON || 'python';
const results = [];
let qaRoot = null;
const t0 = Date.now();

function tail(text, n = 8) {
  return String(text || '').trim().split(/\r?\n/).filter(Boolean).slice(-n).join('\n');
}

function runStep(name, cmd, args, opts = {}) {
  const started = Date.now();
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeout || 600000,
    env: { ...process.env, ...(opts.env || {}) },
  });
  const ms = Date.now() - started;
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const ok = res.status === 0 && !res.error;
  let detail = tail(out, 1);
  if (opts.detail) {
    try { detail = opts.detail(out) || detail; } catch { /* ignore */ }
  }
  results.push({ name, ok, ms, detail, error: res.error ? String(res.error) : '' });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${(ms / 1000).toFixed(1)}s)${detail ? ` — ${detail}` : ''}`);
  if (!ok) {
    if (res.error) console.error(`      spawn error: ${res.error.message || res.error}`);
    console.error(tail(out, 35).split('\n').map((line) => `      ${line}`).join('\n'));
  }
  return ok;
}

function staticAudit() {
  const started = Date.now();
  const problems = [];
  const notes = [];

  // Catalog generation below verifies file size, SHA-256, attribution and variants.
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  try {
    const datasets = readJson('atlas-data/registry.json').datasets || [];
    notes.push(`datasets ${datasets.length}`);
    const layers = readJson('atlas-layers/registry.json').layers || [];
    const styles = readJson('atlas-styles/registry.json').styles || [];
    const recipes = fs.readdirSync(path.join(ROOT, 'atlas-recipes')).filter((f) => f.endsWith('.json')).map((f) => readJson(`atlas-recipes/${f}`));
    notes.push(`layers ${layers.length} · styles ${styles.length} · recipes ${recipes.length}`);
    const mapStyles = styles.filter((s) => (s.kind || 'map') === 'map').length;
    if (!mapStyles) problems.push('No map styles registered');
    for (const [kind, items] of Object.entries({ layers, styles, recipes })) {
      const ids = new Set(items.map(item => item.id));
      if (!items.length || ids.size !== items.length || items.some(item => !item.id)) {
        problems.push('Empty registry, missing or duplicate IDs in ' + kind);
      }
    }
  } catch (err) {
    problems.push(`asset registry read failed: ${err.message}`);
  }

  // 3) Required v1.0 artifacts
  const required = [
    'index.html',
    'map-atlas/index.html',
    'map-atlas/catalog-data.js',
    'map-atlas/assets/work-coastal-overview.jpg',
    'map-atlas/assets/style-atlas-coast.jpg',
    'map-atlas/assets/style-atlas-warm.jpg',
    'map-atlas/assets/style-silk.jpg',
    'map-atlas/assets/style-neutral.jpg',
    'map-atlas/assets/style-ocean-dark.jpg',
    'map-atlas/assets/style-ocean-light.jpg',
    'atlas-pilots/index.html',
    'coastal-cities/index.html',
    'coastal-cities/atlas/index.html',
    'global-oil-gas/index.html',
    'global-oil-gas/data/map.json',
    'global-oil-gas/exports/global-oil-gas.png',
    'global-oil-gas/thumbs/global-oil-gas.jpg',
    'map-atlas/assets/work-global-oil-gas.jpg',
    'coastal-cities/atlas/data/dossiers.json',
    'coastal-cities/atlas/plates/coastal-china-overview/index.html',
    'coastal-cities/atlas/plates/coastal-china-people/index.html',
    'coastal-cities/atlas/plates/coastal-china-culture/index.html',
    'coastal-cities/atlas/exports/coastal-china-overview.png',
    'coastal-cities/atlas/exports/coastal-china-people.png',
    'coastal-cities/atlas/exports/coastal-china-culture.png',
    'docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md',
    'docs/evidence/map-atlas-v1/DATA_AUDIT.md',
    'docs/evidence/map-atlas-v1/README.md',
    'docs/evidence/map-atlas-controls/README.md',
    'docs/evidence/map-atlas-controls/global-settings.jpg',
    'docs/evidence/map-atlas-controls/bathymetry-aligned-europe.jpg',
    'skills/map-atlas/templates/showcase-atlas.html',
    'skills/map-atlas/templates/README.md',
    'scripts/verify-release.mjs',
    'atlas-data/scripts/stage_coastal_atlas.py',
    'atlas-data/scripts/prepare_global_oil_gas.py',
    'atlas-data/scripts/prepare_global_layers.py',
    'atlas-data/scripts/prepare_rivers.py',
    'atlas-data/scripts/stage_global_oil_gas.py',
    'atlas-data/datasets/world/rivers-10m.geojson',
    'atlas-data/datasets/global-layers/world-carbon-trade-flows.geojson',
    'docs/evidence/map-atlas-controls/coastal-city-card.jpg',
    'docs/evidence/map-atlas-controls/global-carbon-flows.jpg',
    'docs/evidence/map-atlas-controls/global-night-lights.jpg',
    'atlas-data/scripts/build_map_atlas_catalog.mjs',
    'scripts/check-atlas-catalog.mjs',
    'scripts/check-global-oil-gas.mjs',
    'scripts/check-atlas-loading.mjs',
    'scripts/check-staged-showcase.mjs',
    'scripts/package-atlas.mjs',
    'scripts/verify-live.mjs',
    'atlas-engine/release-specs.json',
    'atlas-engine/card-layouts/coastal-city.json',
    'atlas-data/PREPARATION.md',
    'atlas-data/DATA_AUDIT.md',
    'atlas-data/scripts/refresh_ocean_weather.py',
    'atlas-data/scripts/lib/streamlines.py',
    'atlas-data/datasets/global-layers/ocean-wind-streamlines.geojson',
    'atlas-data/datasets/global-layers/ocean-current-streamlines.geojson',
    'atlas-data/scripts/build_vector_fields.py',
    'scripts/check-windy.mjs',
    'scripts/check-search.mjs',
    'scripts/check-atlas-v2.cjs',
    'scripts/check-atlas-player-gate.cjs',
    'scripts/r2-manifest.mjs',
    'scripts/upload-r2.mjs',
    'cors-pmtiles.json',
  ];
  for (const rel of required) {
    if (!fs.existsSync(path.join(ROOT, rel))) problems.push(`required artifact missing: ${rel}`);
  }
  const specs = [
    'coastal-china-overview', 'coastal-china-people', 'coastal-china-culture',
    'europe-geothermal', 'europe-tz', 'cee-ukraine-energy',
    'oceanhub-opportunity-pilot', 'me-market-225-pilot', 'global-oil-gas',
  ];
  for (const id of specs) {
    if (!fs.existsSync(path.join(ROOT, `atlas-engine/specs/pilots/${id}.spec.json`))) problems.push(`pilot spec missing: ${id}`);
  }
  if (!fs.existsSync(path.join(ROOT, 'atlas-engine/specs/examples/world-tz-overlay.spec.json'))) problems.push('example spec missing: world-tz-overlay');

  // 4) Local link/asset audit for core pages (skip external URLs, anchors, data URIs)
  const auditPages = [
    'index.html',
    'map-atlas/index.html',
    'atlas-pilots/index.html',
    'coastal-cities/atlas/index.html',
    'global-oil-gas/index.html',
    'coastal-cities/index.html',
    ...['coastal-china-overview', 'coastal-china-people', 'coastal-china-culture'].map((id) => `coastal-cities/atlas/plates/${id}/index.html`),
  ];
  let linkCount = 0;
  for (const rel of auditPages) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    // Ignore inline script bodies (dynamic template strings) but keep <script src="…">.
    const html = fs.readFileSync(full, 'utf8').replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, '');
    const re = /\b(?:href|src)\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(html))) {
      const raw = m[1].trim();
      if (!raw || raw.startsWith('#') || raw.startsWith('data:') || raw.startsWith('mailto:') || raw.startsWith('javascript:')) continue;
      if (/^(?:https?:)?\/\//i.test(raw)) continue;
      const clean = decodeURIComponent(raw.split('#')[0].split('?')[0]);
      if (!clean) continue;
      linkCount += 1;
      const target = clean.startsWith('/') ? path.join(ROOT, clean) : path.resolve(path.dirname(full), clean);
      if (!fs.existsSync(target)) problems.push(`broken local link in ${rel}: ${raw}`);
    }
  }
  notes.push(`local links ${linkCount}`);

  // 5) Convergence markers & remote-asset guard (new pages only; legacy archive exempt)
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const portal = read('index.html');
  for (const [label, re] of [
    ['portal narrative heading', /叙事地图 · 两段讲述/],
    ['portal flagship heading', /图集示例 · 旗舰/],
    ['portal platform heading', /Map Atlas 平台/],
    ['portal flagship link', /href="coastal-cities\/atlas\/index\.html"/],
    ['portal catalog link', /href="map-atlas\/index\.html"/],
    ['portal global oil & gas link', /href="global-oil-gas\/index\.html"/],
    ['portal archive label', /城市档案版（归档）/],
  ]) {
    if (!re.test(portal)) problems.push(`convergence marker missing: ${label}`);
  }
  const pilots = read('atlas-pilots/index.html');
  if (!/早期试点地图（归档）/.test(pilots)) problems.push('convergence marker missing: atlas-pilots archive heading');
  if (!/当前旗舰示例/.test(pilots)) problems.push('convergence marker missing: atlas-pilots showcase block');
  const legacy = read('coastal-cities/index.html');
  if (!/归档 · 城市档案版/.test(legacy) || !/href="atlas\/index\.html"/.test(legacy)) problems.push('convergence marker missing: legacy archive banner');
  const catalogHtml = read('map-atlas/index.html');
  for (const [label, re] of [
    ['catalog works section', /id="works"/],
    ['catalog layers section', /id="layers"/],
    ['catalog styles section', /id="styles"/],
    ['catalog recipes section', /id="recipes"/],
    ['catalog data script', /src="catalog-data\.js"/],
  ]) {
    if (!re.test(catalogHtml)) problems.push(`catalog marker missing: ${label}`);
  }
  if (!/map-atlas\/index\.html/.test(pilots)) problems.push('atlas-pilots does not link to the Map Atlas catalog');
  // generated catalog must be in sync with registries
  {
    const sync = spawnSync(NODE, ['atlas-data/scripts/build_map_atlas_catalog.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
    if (sync.status !== 0) problems.push('Catalog or dataset audit failed: ' + (sync.stderr || sync.error));
    else notes.push('catalog and dataset audit in sync');
  }
  for (const rel of ['index.html', 'map-atlas/index.html', 'atlas-pilots/index.html', 'coastal-cities/atlas/index.html', 'global-oil-gas/index.html']) {
    const html = read(rel);
    if (/<(?:script|img|link)\b[^>]*(?:src|href)\s*=\s*["']https?:\/\//i.test(html)) {
      problems.push(`remote asset reference in new page: ${rel}`);
    }
  }
  // 5) Vector-fields manifest & PNG integrity (managed outside GeoJSON registry)
  try {
    const vfDir = path.join(ROOT, 'atlas-data/datasets/global-layers/vector-fields');
    const vfManifest = JSON.parse(fs.readFileSync(path.join(vfDir, 'manifest.json'), 'utf8'));
    if (vfManifest?.format !== 'atlas-vector-field-v1' || !vfManifest.fields || typeof vfManifest.fields !== 'object') {
      problems.push('vector-fields/manifest.json has invalid format');
    } else {
      let vfCount = 0;
      for (const [id, entry] of Object.entries(vfManifest.fields)) {
        const files = [entry?.global?.file, ...((entry?.regions || []).map((r) => r?.file))];
        for (const relFile of files) {
          if (typeof relFile !== 'string' || !relFile.trim()) {
            problems.push(`vector-fields/${id} references empty file`);
            continue;
          }
          const resolved = path.resolve(vfDir, relFile);
          if (!resolved.startsWith(vfDir + path.sep) || !fs.existsSync(resolved) || fs.statSync(resolved).size === 0) {
            problems.push(`vector-fields/${id} missing or empty asset: ${relFile}`);
          } else {
            vfCount += 1;
          }
        }
      }
      notes.push(`vector-fields ${vfCount} assets ok`);
    }
  } catch (err) {
    problems.push(`vector-fields manifest check failed: ${err.message}`);
  }

  const ms = Date.now() - started;
  const ok = problems.length === 0;
  const detail = `${notes.join(' · ')}${problems.length ? ` · ${problems.length} problem(s)` : ''}`;
  results.push({ name: 'static audit (data · links · brief)', ok, ms, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  static audit (data · links · brief)  (${(ms / 1000).toFixed(1)}s) — ${detail}`);
  if (!ok) console.log(problems.map((p) => `      ${p}`).join('\n'));
  return ok;
}

console.log('Map Atlas v1.0 release gate' + (QUICK ? ' (quick)' : ''));
console.log('');

// 1) Engine unit tests
{
  const testDir = path.join(ROOT, 'atlas-engine/tests');
  const files = fs.readdirSync(testDir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join('atlas-engine/tests', f));
  runStep('engine unit tests', NODE, ['--test', ...files], {
    timeout: 180000,
    detail: (out) => {
      const pass = (out.match(/ℹ pass (\d+)/) || [])[1];
      const fail = (out.match(/ℹ fail (\d+)/) || [])[1];
      return pass ? `${pass} passed, ${fail || 0} failed` : '';
    },
  });
}

runStep('staged showcase freshness', NODE, ['scripts/check-staged-showcase.mjs'], {
  timeout: 180000,
  detail: (out) => (out.match(/PASS .*/) || [''])[0],
});

if (!QUICK) {
  // 2) Golden QA specs
  const qaSpecs = JSON.parse(fs.readFileSync(path.join(ROOT, 'atlas-engine/release-specs.json'), 'utf8'))
    .map(key => `atlas-engine/specs/${key}.spec.json`);
  fs.mkdirSync(path.join(ROOT, 'atlas-output'), { recursive: true });
  qaRoot = fs.mkdtempSync(path.join(ROOT, 'atlas-output', 'gate-'));
  console.log('QA output: ' + qaRoot);
  for (const spec of qaSpecs) {
    const id = path.basename(spec, '.spec.json');
    runStep(`qa ${id}`, NODE, ['atlas-engine/bin/atlas.mjs', 'qa', spec, '--out', qaRoot], {
      timeout: 300000,
      detail: (out) => {
        const line = out.split(/\r?\n/).filter((l) => l.startsWith('QA ')).pop();
        return line || '';
      },
    });
  }

  runStep('qa example infoCard', NODE, ['atlas-engine/bin/atlas.mjs', 'qa', 'atlas-engine/specs/examples/countries-population.spec.json', '--out', qaRoot], {
    timeout: 300000,
    detail: (out) => (out.split(/\r?\n/).filter((l) => l.startsWith('QA ')).pop() || ''),
  });
  runStep('qa pmtiles pilot', NODE, ['atlas-engine/bin/atlas.mjs', 'qa', 'atlas-engine/specs/pilots/me-market-225-pilot.spec.json', '--out', qaRoot], {
    timeout: 300000,
    detail: (out) => (out.split(/\r?\n/).filter((l) => l.startsWith('QA ')).pop() || ''),
  });

  // 3) Portal / living-atlas interactions + chongzhen + assets
  runStep('living-atlas interactions', NODE, ['living-atlas/qa/interactions.mjs'], {
    timeout: 240000,
    detail: (out) => (out.match(/Interaction checks: .*/) || [''])[0],
  });
  runStep('atlas catalog page checks', NODE, ['scripts/check-atlas-catalog.mjs'], {
    timeout: 180000,
    detail: (out) => (out.match(/Catalog checks: .*/) || [''])[0],
  });
  for (const mapId of ['global-oil-gas', 'coastal-china-overview']) {
    runStep('deferred loading ' + mapId, NODE, ['scripts/check-atlas-loading.mjs', path.join(qaRoot, mapId, 'web')]);
  }
  runStep('global oil & gas layer toggle checks', NODE, ['scripts/check-global-oil-gas.mjs'], {
    env: { ATLAS_WEB_DIR: path.join(qaRoot, 'global-oil-gas', 'web') },
    timeout: 180000,
    detail: (out) => (out.match(/Global oil & gas checks: .*/) || [''])[0],
  });
  runStep('windy ocean weather checks', NODE, ['scripts/check-windy.mjs'], {
    env: { ATLAS_WEB_DIR: path.join(qaRoot, 'global-oil-gas', 'web') },
    timeout: 180000,
  });
  runStep('offline search checks', NODE, ['scripts/check-search.mjs'], {
    env: { ATLAS_WEB_DIR: path.join(qaRoot, 'global-oil-gas', 'web') },
    timeout: 180000,
  });
  {
    const dir = path.join(ROOT, 'chongzhen/tests');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.cjs')).sort().map((f) => path.join('chongzhen/tests', f));
    runStep('chongzhen unit tests', NODE, ['--test', ...files], {
      timeout: 180000,
      detail: (out) => {
        const pass = (out.match(/# pass (\d+)/) || out.match(/ℹ pass (\d+)/) || [])[1];
        const fail = (out.match(/# fail (\d+)/) || out.match(/ℹ fail (\d+)/) || [])[1];
        return pass ? `${pass} passed, ${fail || 0} failed` : '';
      },
    });
  }
  runStep('chongzhen evidence compile --check', NODE, ['chongzhen/evidence/compile.cjs', '--check'], { timeout: 120000 });
  runStep('chongzhen atlas v2 gate', NODE, ['scripts/check-atlas-v2.cjs'], { timeout: 120000 });
  runStep('chongzhen player gate', NODE, ['scripts/check-atlas-player-gate.cjs'], { timeout: 120000 });
  runStep('atlas-data python unit tests', PYTHON, ['-m', 'unittest', 'discover', '-s', 'atlas-data/tests', '-p', 'test_*.py'], { timeout: 120000 });
  runStep('verify living-atlas assets', PYTHON, ['tools/verify_assets.py'], { timeout: 120000 });
}

// 4) Static audit (always)
staticAudit();

const failed = results.filter((r) => !r.ok);
if (qaRoot && failed.length === 0) fs.rmSync(qaRoot, { recursive: true, force: true });
console.log('');
console.log(`Release gate: ${failed.length === 0 ? 'PASS' : 'FAIL'} · ${results.length - failed.length}/${results.length} steps passed · ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (failed.length) {
  console.log('Failed steps: ' + failed.map((r) => r.name).join(', '));
  process.exit(1);
}
