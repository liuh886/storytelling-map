#!/usr/bin/env node
/*
 * Deterministic SHA-256 asset manifest generator for Cloudflare R2 offload.
 *
 *   node scripts/r2-manifest.mjs [--scope all|public|private] [--out path] [--root dir]
 *
 * Classifies repository assets cleanly without mutating or deleting local data:
 *   - public:  registered redistributable PMTiles and raster layers (+ projection variants)
 *   - private: raw source caches under atlas-data/.cache/ (excluding partial/temp/test junk)
 *
 * Output is strictly deterministic (sorted by bucket_scope then object_key, no timestamp).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cacheControlForAsset,
  contentTypeForPath,
  isImmutableAssetName,
  publicObjectKeyForDatasetPath,
  validateObjectKey,
} from '../atlas-engine/src/engine/asset-url.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_FORMATS = new Set(['pmtiles', 'raster']);
const CACHE_EXCLUDE_PATTERNS = [
  /\.part$/i,
  /\.tmp$/i,
  /(?:^|\/)shallow-test-.*\.webp$/i,
  /(?:^|\/)search\d*\.txt$/i,
  /(?:^|\/)\.DS_Store$/,
  /(?:^|\/)Thumbs\.db$/i,
];

function asciiCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Stream-hash a file using the requested algorithm (handles >1 GiB files in constant memory).
 * @param {string} filePath
 * @param {'sha256' | 'md5'} algorithm
 * @returns {Promise<string>}
 */
export function hashFileStream(filePath, algorithm = 'sha256') {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Verify that a path resolves strictly within rootDir (blocking traversal and escaping symlinks).
 * @param {string} rootDir
 * @param {string} candidatePath
 * @returns {string} real absolute path
 */
export function assertContainedPath(rootDir, candidatePath) {
  const realRoot = fs.realpathSync(rootDir);
  const abs = path.isAbsolute(candidatePath) ? candidatePath : path.resolve(realRoot, candidatePath);
  const realCandidate = fs.realpathSync(abs);
  const rel = path.relative(realRoot, realCandidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes repository root: ${candidatePath}`);
  }
  return realCandidate;
}

function shouldExcludeCacheFile(relUnderCache) {
  return CACHE_EXCLUDE_PATTERNS.some((re) => re.test(relUnderCache));
}

function walkFiles(dirPath, rootDir = dirPath, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => asciiCompare(a.name, b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rootDir, acc);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * Build a deterministic R2 offload manifest for public and/or private assets.
 * @param {{ root?: string, scope?: 'all' | 'public' | 'private' }} [opts]
 */
export async function buildManifest({ root = DEFAULT_ROOT, scope = 'all' } = {}) {
  if (!['all', 'public', 'private'].includes(scope)) {
    throw new Error(`Invalid scope "${scope}": expected all, public, or private`);
  }
  const realRoot = fs.realpathSync(root);
  const assets = [];
  const skipped = [];
  const seenKeys = new Set();

  const pushAsset = async ({ bucketScope, absPath, objectKey, datasetId = null, sha256 = null }) => {
    const safeAbs = assertContainedPath(realRoot, absPath);
    const stat = fs.statSync(safeAbs);
    if (!stat.isFile()) {
      throw new Error(`Asset is not a regular file: ${absPath}`);
    }
    const safeKey = validateObjectKey(objectKey);
    const dedupeKey = `${bucketScope}:${safeKey}`;
    if (seenKeys.has(dedupeKey)) {
      throw new Error(`Duplicate object key in manifest: ${dedupeKey}`);
    }
    seenKeys.add(dedupeKey);
    const sourcePath = validateObjectKey(path.relative(realRoot, safeAbs).replaceAll('\\', '/'));
    const digest = sha256 || await hashFileStream(safeAbs, 'sha256');
    const finalKey = bucketScope === 'public'
      ? publicObjectKeyForDatasetPath(sourcePath, digest)
      : safeKey;
    const immutable = bucketScope === 'public' ? isImmutableAssetName(finalKey) : false;
    const entry = {
      bucket_scope: bucketScope,
      object_key: finalKey,
      source_path: sourcePath,
      ...(datasetId ? { dataset_id: datasetId } : {}),
      byte_size: stat.size,
      sha256: digest,
      content_type: contentTypeForPath(sourcePath),
      cache_control: cacheControlForAsset({ bucketScope, objectKey: finalKey, immutable }),
      immutable,
    };
    assets.push(entry);
  };

  if (scope === 'all' || scope === 'public') {
    const registryPath = path.join(realRoot, 'atlas-data', 'registry.json');
    if (fs.existsSync(registryPath)) {
      const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
      for (const dataset of registry.datasets || []) {
        if (!PUBLIC_FORMATS.has(dataset.format)) continue;
        if (dataset.license?.redistributable !== true) {
          skipped.push({ reason: 'not-redistributable', dataset_id: dataset.id, source_path: dataset.path });
          continue;
        }
        const primaryAbs = assertContainedPath(realRoot, dataset.path);
        const primaryRel = path.relative(realRoot, primaryAbs).replaceAll('\\', '/');
        const primarySha = await hashFileStream(primaryAbs, 'sha256');
        await pushAsset({
          bucketScope: 'public',
          absPath: primaryAbs,
          objectKey: publicObjectKeyForDatasetPath(primaryRel, primarySha),
          datasetId: dataset.id,
          sha256: primarySha,
        });
        const variants = dataset.projectionVariants || {};
        for (const proj of Object.keys(variants).sort(asciiCompare)) {
          const variantAbs = assertContainedPath(realRoot, variants[proj]);
          const variantRel = path.relative(realRoot, variantAbs).replaceAll('\\', '/');
          const variantSha = await hashFileStream(variantAbs, 'sha256');
          await pushAsset({
            bucketScope: 'public',
            absPath: variantAbs,
            objectKey: publicObjectKeyForDatasetPath(variantRel, variantSha),
            datasetId: dataset.id,
            sha256: variantSha,
          });
        }
      }
    }
  }

  if (scope === 'all' || scope === 'private') {
    const cacheDir = path.join(realRoot, 'atlas-data', '.cache');
    if (fs.existsSync(cacheDir)) {
      const files = walkFiles(cacheDir);
      for (const absPath of files) {
        const safeAbs = assertContainedPath(realRoot, absPath);
        const relUnderCache = path.relative(cacheDir, safeAbs).replaceAll('\\', '/');
        if (shouldExcludeCacheFile(relUnderCache)) {
          skipped.push({
            reason: 'excluded-temp-or-test',
            source_path: path.relative(realRoot, safeAbs).replaceAll('\\', '/'),
          });
          continue;
        }
        await pushAsset({
          bucketScope: 'private',
          absPath: safeAbs,
          objectKey: `cache/${relUnderCache}`,
        });
      }
    }
  }

  assets.sort((a, b) => asciiCompare(a.bucket_scope, b.bucket_scope) || asciiCompare(a.object_key, b.object_key));
  skipped.sort((a, b) => asciiCompare(a.source_path || '', b.source_path || ''));

  const summarize = (items) => ({
    count: items.length,
    total_bytes: items.reduce((sum, item) => sum + item.byte_size, 0),
  });

  return {
    schema_version: 1,
    scope,
    summary: {
      public: summarize(assets.filter((item) => item.bucket_scope === 'public')),
      private: summarize(assets.filter((item) => item.bucket_scope === 'private')),
      total: summarize(assets),
      skipped_count: skipped.length,
    },
    assets,
    skipped,
  };
}

function parseArgs(argv) {
  const opts = { root: DEFAULT_ROOT, scope: 'all', out: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--scope') {
      opts.scope = argv[++i];
      if (!opts.scope) throw new Error('missing value for --scope');
    } else if (arg === '--out') {
      opts.out = argv[++i];
      if (!opts.out) throw new Error('missing value for --out');
    } else if (arg === '--root') {
      opts.root = path.resolve(argv[++i]);
      if (!opts.root) throw new Error('missing value for --root');
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write('Usage: node scripts/r2-manifest.mjs [--scope all|public|private] [--out file.json] [--root dir]\n');
    process.exit(0);
  }
  const manifest = await buildManifest({ root: opts.root, scope: opts.scope });
  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, json, 'utf8');
    const pubMB = (manifest.summary.public.total_bytes / (1024 * 1024)).toFixed(2);
    const privMB = (manifest.summary.private.total_bytes / (1024 * 1024)).toFixed(2);
    process.stderr.write(
      `Wrote ${outPath} (public: ${manifest.summary.public.count} files / ${pubMB} MiB; private: ${manifest.summary.private.count} files / ${privMB} MiB; skipped: ${manifest.summary.skipped_count})\n`
    );
  } else {
    process.stdout.write(json);
  }
}
