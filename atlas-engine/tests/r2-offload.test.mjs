import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cacheControlForAsset,
  contentTypeForPath,
  isImmutableAssetName,
  normalizeAssetBaseUrl,
  publicObjectKeyForDatasetPath,
  resolvePublicAssetUrl,
  validateObjectKey,
} from '../src/engine/asset-url.mjs';
import { buildSpec } from '../src/engine/build.mjs';
import { assertContainedPath, buildManifest } from '../../scripts/r2-manifest.mjs';
import { loadR2Config, runUploadPlan, signS3Request } from '../../scripts/upload-r2.mjs';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..');
const PILOT_B = path.join(ENGINE_ROOT, 'specs/pilots/me-market-225-pilot.spec.json');
const EUROPE_TZ = path.join(ENGINE_ROOT, 'specs/pilots/europe-tz.spec.json');

const SAMPLE_SHA = 'a'.repeat(64);

test('contentTypeForPath maps PMTiles, rasters, geospatial and archive formats', () => {
  assert.equal(contentTypeForPath('me-region-protomaps-20261217-z8.pmtiles'), 'application/vnd.pmtiles');
  assert.equal(contentTypeForPath('dem.tif'), 'image/tiff');
  assert.equal(contentTypeForPath('dem.TIFF'), 'image/tiff');
  assert.equal(contentTypeForPath('tile.png'), 'image/png');
  assert.equal(contentTypeForPath('bathymetry.webp'), 'image/webp');
  assert.equal(contentTypeForPath('layer.geojson'), 'application/geo+json');
  assert.equal(contentTypeForPath('IHFC_2024_GHFDB.dbf'), 'application/octet-stream');
  assert.equal(contentTypeForPath('etopo1.nc'), 'application/x-netcdf');
  assert.equal(contentTypeForPath('unknown.xyz'), 'application/octet-stream');
});

test('validateObjectKey and assertContainedPath reject path traversal and invalid characters', () => {
  const valid = [
    'datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles',
    'datasets/europe/bathymetry-world.0123456789abcdef.webp',
    'cache/europe-atlas/ihfc/IHFC_2024_GHFDB.dbf',
  ];
  for (const key of valid) assert.equal(validateObjectKey(key), key);

  const invalid = [
    '',
    '/leading/slash.pmtiles',
    'trailing/slash/',
    '../escape.pmtiles',
    'datasets/../secret.json',
    'datasets/./file.webp',
    'datasets//double.webp',
    'datasets\\backslash.webp',
    'datasets/%2e%2e/secret.json',
    'datasets/a%2fb.webp',
    'datasets/a%5cb.webp',
    'datasets/file.webp?version=1',
    'datasets/file.webp#frag',
    'datasets/file\0.webp',
    'C:/Windows/System32/drivers/etc/hosts',
  ];
  for (const bad of invalid) {
    assert.throws(() => validateObjectKey(bad), `expected rejection for ${JSON.stringify(bad)}`);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-r2-contain-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-r2-outside-'));
  const secret = path.join(outside, 'secret.txt');
  fs.writeFileSync(secret, 'nope', 'utf8');
  try {
    assert.throws(() => assertContainedPath(tmp, '../outside/secret.txt'));
    assert.throws(() => assertContainedPath(tmp, secret));
    const link = path.join(tmp, 'escape-link');
    try {
      fs.symlinkSync(secret, link);
      assert.throws(() => assertContainedPath(tmp, link));
    } catch (err) {
      // Windows without symlink privilege may emit EPERM; skip only symlink creation in that case.
      if (err?.code !== 'EPERM') throw err;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('cacheControlForAsset and object keys enforce immutable caching cleanly', () => {
  const datedPmtiles = 'datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles';
  const hashedPmtiles = `datasets/pmtiles/me-region-protomaps-20261217-z8.${SAMPLE_SHA.slice(0, 16)}.pmtiles`;
  // Date-stamped names alone are mutable on same-day rebuilds; only content-hashed keys are immutable.
  assert.equal(isImmutableAssetName(datedPmtiles), false);
  assert.equal(
    cacheControlForAsset({ bucketScope: 'public', objectKey: datedPmtiles }),
    'public, max-age=86400, stale-while-revalidate=604800'
  );
  assert.equal(
    publicObjectKeyForDatasetPath('atlas-data/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles', SAMPLE_SHA),
    hashedPmtiles
  );
  assert.equal(isImmutableAssetName(hashedPmtiles), true);
  assert.equal(
    cacheControlForAsset({ bucketScope: 'public', objectKey: hashedPmtiles }),
    'public, max-age=31536000, immutable'
  );

  const hashedRaster = publicObjectKeyForDatasetPath('atlas-data/datasets/europe/bathymetry-world.webp', SAMPLE_SHA);
  assert.equal(hashedRaster, 'datasets/europe/bathymetry-world.aaaaaaaaaaaaaaaa.webp');
  assert.equal(
    cacheControlForAsset({ bucketScope: 'public', objectKey: hashedRaster }),
    'public, max-age=31536000, immutable'
  );

  const hashedVariant = publicObjectKeyForDatasetPath(
    'atlas-data/datasets/europe/bathymetry-world.equal-area.webp',
    SAMPLE_SHA
  );
  assert.equal(hashedVariant, 'datasets/europe/bathymetry-world.aaaaaaaaaaaaaaaa.equal-area.webp');
  assert.equal(isImmutableAssetName(hashedVariant), true);

  assert.equal(
    cacheControlForAsset({ bucketScope: 'public', objectKey: 'datasets/europe/bathymetry-world.webp' }),
    'public, max-age=86400, stale-while-revalidate=604800'
  );
  assert.equal(
    cacheControlForAsset({ bucketScope: 'private', objectKey: 'cache/raw.dbf' }),
    'private, max-age=0, no-store'
  );
});

test('normalizeAssetBaseUrl accepts safe HTTPS/loopback URLs and rejects unsafe schemes', () => {
  assert.equal(normalizeAssetBaseUrl(undefined), null);
  assert.equal(normalizeAssetBaseUrl(''), null);
  assert.equal(normalizeAssetBaseUrl('https://tiles.zhihaol.eu.org/'), 'https://tiles.zhihaol.eu.org');
  assert.equal(normalizeAssetBaseUrl('http://localhost:8000/r2/'), 'http://localhost:8000/r2');
  assert.equal(normalizeAssetBaseUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.throws(() => normalizeAssetBaseUrl('javascript:alert(1)'));
  assert.throws(() => normalizeAssetBaseUrl('http://tiles.zhihaol.eu.org'));
  assert.throws(() => normalizeAssetBaseUrl('https://user:pass@tiles.zhihaol.eu.org'));
  assert.throws(() => normalizeAssetBaseUrl('https://tiles.zhihaol.eu.org?foo=bar'));
  assert.throws(() => normalizeAssetBaseUrl('https://tiles.zhihaol.eu.org/#hash'));
});

test('manifest generation is deterministic and dry-run skips unchanged assets via prev-manifest', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-r2-manifest-'));
  try {
    const pmtilesPath = path.join(tmp, 'atlas-data/datasets/pmtiles/test-20261225-z5.pmtiles');
    const rasterPath = path.join(tmp, 'atlas-data/datasets/demo/layer.webp');
    const rasterVarPath = path.join(tmp, 'atlas-data/datasets/demo/layer.equal-area.webp');
    const privatePath = path.join(tmp, 'atlas-data/.cache/demo/raw.dbf');
    const junkPath = path.join(tmp, 'atlas-data/.cache/demo/download.nc.part');
    const nonRedistPath = path.join(tmp, 'atlas-data/datasets/demo/restricted.pmtiles');
    for (const file of [pmtilesPath, rasterPath, rasterVarPath, privatePath, junkPath, nonRedistPath]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
    }
    fs.writeFileSync(pmtilesPath, 'fake-pmtiles-v1');
    fs.writeFileSync(rasterPath, 'fake-webp-v1');
    fs.writeFileSync(rasterVarPath, 'fake-webp-ea-v1');
    fs.writeFileSync(privatePath, 'fake-dbf-v1');
    fs.writeFileSync(junkPath, 'partial');
    fs.writeFileSync(nonRedistPath, 'restricted');
    fs.writeFileSync(
      path.join(tmp, 'atlas-data/registry.json'),
      JSON.stringify({
        registryVersion: '0.1',
        datasets: [
          {
            id: 'test-raster',
            format: 'raster',
            path: 'atlas-data/datasets/demo/layer.webp',
            projectionVariants: { 'equal-area': 'atlas-data/datasets/demo/layer.equal-area.webp' },
            license: { redistributable: true },
          },
          {
            id: 'test-pmtiles',
            format: 'pmtiles',
            path: 'atlas-data/datasets/pmtiles/test-20261225-z5.pmtiles',
            license: { redistributable: true },
          },
          {
            id: 'restricted-pmtiles',
            format: 'pmtiles',
            path: 'atlas-data/datasets/demo/restricted.pmtiles',
            license: { redistributable: false },
          },
        ],
      })
    );

    const m1 = await buildManifest({ root: tmp, scope: 'all' });
    const m2 = await buildManifest({ root: tmp, scope: 'all' });
    assert.equal(JSON.stringify(m1), JSON.stringify(m2));
    assert.equal(m1.summary.public.count, 3);
    assert.equal(m1.summary.private.count, 1);
    assert.equal(m1.summary.skipped_count, 2);
    assert.equal('generatedAt' in m1, false);
    assert.equal('generated_at' in m1, false);

    const allKeys = m1.assets.map((a) => `${a.bucket_scope}:${a.object_key}`);
    assert.deepEqual(allKeys, [...allKeys].sort());

    const planSame = await runUploadPlan({ manifest: m1, prevManifest: m1, root: tmp, dryRun: true, env: {} });
    assert.equal(planSame.summary.upload_files, 0);
    assert.equal(planSame.summary.skip_files, 4);

    fs.writeFileSync(pmtilesPath, 'fake-pmtiles-v2');
    const pmtilesV2Sha = crypto.createHash('sha256').update('fake-pmtiles-v2').digest('hex').slice(0, 16);
    const m3 = await buildManifest({ root: tmp, scope: 'all' });
    const planDiff = await runUploadPlan({ manifest: m3, prevManifest: m1, root: tmp, dryRun: true, env: {} });
    assert.equal(planDiff.summary.upload_files, 1);
    assert.equal(planDiff.summary.skip_files, 3);
    assert.equal(planDiff.actions.find((a) => a.action === 'UPLOAD').object_key, `datasets/pmtiles/test-20261225-z5.${pmtilesV2Sha}.pmtiles`);

    assert.throws(() => loadR2Config({ R2_ACCESS_KEY_ID: 'ak' }, new Set(['public'])), /Missing required R2 environment variable/);
    await assert.rejects(
      () => runUploadPlan({ manifest: m1, root: tmp, dryRun: false, env: {} }),
      /Missing required R2 environment variable/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('signS3Request produces deterministic AWS4-HMAC-SHA256 authorization header', () => {
  const url = new URL('https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/test-bucket/datasets/pmtiles/a.pmtiles');
  const headers = signS3Request({
    method: 'HEAD',
    url,
    payloadHash: crypto.createHash('sha256').update('').digest('hex'),
    accessKeyId: 'TESTKEY',
    secretAccessKey: 'TESTSECRET',
    date: new Date('2026-12-25T00:00:00Z'),
  });
  assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=TESTKEY\/20261225\/auto\/s3\/aws4_request, SignedHeaders=/);
  assert.equal(headers['x-amz-date'], '20261225T000000Z');
});

test('cors-pmtiles.json allows MapLibre Range requests with strict origins', () => {
  const cors = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'cors-pmtiles.json'), 'utf8'));
  assert.ok(Array.isArray(cors.rules) && cors.rules.length === 1);
  const rule = cors.rules[0];
  assert.deepEqual(rule.allowed.methods, ['GET', 'HEAD']);
  for (const h of ['Accept-Ranges', 'Content-Range', 'Content-Length', 'ETag']) {
    assert.ok(rule.exposeHeaders.includes(h), `missing exposeHeader ${h}`);
  }
  assert.ok(rule.allowed.origins.includes('https://*.zhihaol.eu.org'));
  assert.ok(rule.allowed.origins.includes('https://liuh886.github.io'));
  assert.ok(!rule.allowed.origins.includes('*'));
  assert.ok(!rule.allowed.origins.some((o) => /^http:\/\/localhost:\*/.test(o)));
});

test('buildSpec supports optional ATLAS_ASSET_BASE_URL for PMTiles and rasters without breaking local builds', async () => {
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-build-r2-'));
  const baseUrl = 'https://tiles.zhihaol.eu.org';
  try {
    const pmLocal = await buildSpec(PILOT_B, { outRoot: path.join(outRoot, 'local'), assetBaseUrl: null });
    const pmRemote = await buildSpec(PILOT_B, { outRoot: path.join(outRoot, 'remote'), assetBaseUrl: `${baseUrl}/` });
    const pmLocalDoc = JSON.parse(fs.readFileSync(path.join(pmLocal.webDir, 'data/map.json'), 'utf8'));
    const pmRemoteDoc = JSON.parse(fs.readFileSync(path.join(pmRemote.webDir, 'data/map.json'), 'utf8'));
    assert.equal(pmLocalDoc.basemap.file, './data/basemap.pmtiles');
    assert.equal(fs.existsSync(path.join(pmLocal.webDir, 'data/basemap.pmtiles')), true);
    const pmtilesPath = path.join(REPO_ROOT, 'atlas-data/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles');
    const pmtilesSha = crypto.createHash('sha256').update(fs.readFileSync(pmtilesPath)).digest('hex');
    assert.equal(
      pmRemoteDoc.basemap.file,
      resolvePublicAssetUrl(baseUrl, 'atlas-data/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles', pmtilesSha)
    );
    assert.equal(fs.existsSync(path.join(pmRemote.webDir, 'data/basemap.pmtiles')), false);

    const rasRemote = await buildSpec(EUROPE_TZ, { outRoot: path.join(outRoot, 'remote'), assetBaseUrl: baseUrl });
    const rasRemoteDoc = JSON.parse(fs.readFileSync(path.join(rasRemote.webDir, 'data/map.json'), 'utf8'));
    const bathy = rasRemoteDoc.layers.find((l) => l.recipe === 'raster');
    const bathyPath = path.join(REPO_ROOT, 'atlas-data/datasets/europe/bathymetry-europe.webp');
    const bathySha = crypto.createHash('sha256').update(fs.readFileSync(bathyPath)).digest('hex');
    assert.equal(bathy.render.image, resolvePublicAssetUrl(baseUrl, 'atlas-data/datasets/europe/bathymetry-europe.webp', bathySha));
    for (const [proj, url] of Object.entries(bathy.render.projectionImages)) {
      assert.ok(url.startsWith(`${baseUrl}/datasets/europe/`), `unexpected projection URL for ${proj}: ${url}`);
      assert.ok(url.includes(`.${proj}.webp`), `missing variant suffix for ${proj}: ${url}`);
    }
    const localWebps = fs.readdirSync(path.join(rasRemote.webDir, 'data')).filter((f) => f.endsWith('.webp'));
    assert.equal(localWebps.length, 0);
  } finally {
    fs.rmSync(outRoot, { recursive: true, force: true });
  }
});
