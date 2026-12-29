#!/usr/bin/env node
/*
 * Zero-dependency Cloudflare R2 uploader with AWS SigV4, deterministic dry-run,
 * SHA-256 / ETag skip checks, and streaming multipart upload for large files.
 *
 *   node scripts/upload-r2.mjs --dry-run [--scope all|public|private] [--manifest file.json] [--prev-manifest file.json]
 *   node scripts/upload-r2.mjs [--scope all|public|private] [--manifest file.json] [--prev-manifest file.json]
 *
 * Required environment variables (only for live upload or --check-remote):
 *   R2_ACCOUNT_ID
 *   R2_ACCESS_KEY_ID
 *   R2_SECRET_ACCESS_KEY
 *   R2_BUCKET_PUBLIC   (when scope includes "public")
 *   R2_BUCKET_PRIVATE  (when scope includes "private")
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateObjectKey } from '../atlas-engine/src/engine/asset-url.mjs';
import { assertContainedPath, buildManifest, hashFileStream } from './r2-manifest.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MULTIPART_THRESHOLD_BYTES = 64 * 1024 * 1024;
const MULTIPART_PART_BYTES = 64 * 1024 * 1024;

function rfc3986Encode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256HexBytes(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function formatAmzDate(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Validate R2 configuration strictly from environment variables (never logs secrets).
 * @param {NodeJS.ProcessEnv} env
 * @param {Set<'public' | 'private'>} scopes
 */
export function loadR2Config(env, scopes) {
  const required = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];
  if (scopes.has('public')) required.push('R2_BUCKET_PUBLIC');
  if (scopes.has('private')) required.push('R2_BUCKET_PRIVATE');
  const missing = required.filter((name) => !env[name] || !String(env[name]).trim());
  if (missing.length) {
    throw new Error(`Missing required R2 environment variable(s): ${missing.join(', ')}`);
  }
  const accountId = String(env.R2_ACCOUNT_ID).trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error('Invalid R2_ACCOUNT_ID: expected 32 hexadecimal characters');
  }
  const checkBucket = (name, value) => {
    const clean = String(value).trim();
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(clean)) {
      throw new Error(`Invalid ${name}: "${clean}" does not match S3/R2 bucket naming rules`);
    }
    return clean;
  };
  return {
    accountId,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    accessKeyId: String(env.R2_ACCESS_KEY_ID).trim(),
    secretAccessKey: String(env.R2_SECRET_ACCESS_KEY).trim(),
    buckets: {
      public: scopes.has('public') ? checkBucket('R2_BUCKET_PUBLIC', env.R2_BUCKET_PUBLIC) : null,
      private: scopes.has('private') ? checkBucket('R2_BUCKET_PRIVATE', env.R2_BUCKET_PRIVATE) : null,
    },
  };
}

/**
 * Build canonical AWS SigV4 signed headers for an R2 S3 API request.
 * @param {{
 *   method: string,
 *   url: URL,
 *   headers?: Record<string, string>,
 *   payloadHash: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   region?: string,
 *   service?: string,
 *   date?: Date,
 * }} req
 */
export function signS3Request({
  method,
  url,
  headers = {},
  payloadHash,
  accessKeyId,
  secretAccessKey,
  region = 'auto',
  service = 's3',
  date = new Date(),
}) {
  const { amzDate, dateStamp } = formatAmzDate(date);
  const canonicalHeadersObj = new Map();
  for (const [k, v] of Object.entries(headers)) {
    canonicalHeadersObj.set(k.toLowerCase(), String(v).trim().replace(/\s+/g, ' '));
  }
  canonicalHeadersObj.set('host', url.host);
  canonicalHeadersObj.set('x-amz-content-sha256', payloadHash);
  canonicalHeadersObj.set('x-amz-date', amzDate);

  const sortedHeaderKeys = [...canonicalHeadersObj.keys()].sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${canonicalHeadersObj.get(k)}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const queryPairs = [];
  for (const [k, v] of url.searchParams.entries()) {
    queryPairs.push([rfc3986Encode(k), rfc3986Encode(v)]);
  }
  queryPairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256HexBytes(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const out = {};
  for (const [k, v] of canonicalHeadersObj.entries()) {
    if (k !== 'host') out[k] = v;
  }
  out.authorization = authorization;
  return out;
}

function objectUrl(config, bucket, objectKey, query = null) {
  const safeKey = validateObjectKey(objectKey);
  const encodedKey = safeKey.split('/').map(rfc3986Encode).join('/');
  const url = new URL(`${config.endpoint}/${rfc3986Encode(bucket)}/${encodedKey}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  }
  return url;
}

async function signedFetch(config, { method, bucket, key, query = null, headers = {}, body = null, payloadHash = null }) {
  const url = objectUrl(config, bucket, key, query);
  const hash = payloadHash ?? (body === null ? sha256HexBytes('') : sha256HexBytes(body));
  const signedHeaders = signS3Request({
    method,
    url,
    headers,
    payloadHash: hash,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
  });
  return fetch(url, { method, headers: signedHeaders, body: body ?? undefined });
}

function manifestEntryMatchesPrev(entry, prev) {
  if (!prev) return false;
  return (
    prev.bucket_scope === entry.bucket_scope &&
    prev.object_key === entry.object_key &&
    prev.sha256 === entry.sha256 &&
    prev.byte_size === entry.byte_size &&
    prev.content_type === entry.content_type &&
    prev.cache_control === entry.cache_control
  );
}

async function remoteIsUnchanged(config, bucket, entry, absPath) {
  const res = await signedFetch(config, { method: 'HEAD', bucket, key: entry.object_key });
  if (res.status === 404) return { unchanged: false, reason: 'missing remote' };
  if (!res.ok) throw new Error(`HEAD ${bucket}/${entry.object_key} failed: HTTP ${res.status}`);
  const remoteSize = Number(res.headers.get('content-length'));
  if (!Number.isFinite(remoteSize) || remoteSize !== entry.byte_size) {
    return { unchanged: false, reason: 'size changed' };
  }
  const remoteType = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const expectedType = entry.content_type?.split(';')[0].trim().toLowerCase();
  if (remoteType && expectedType && remoteType !== expectedType) {
    return { unchanged: false, reason: 'content-type changed' };
  }
  const remoteCache = res.headers.get('cache-control')?.trim().toLowerCase();
  const expectedCache = entry.cache_control?.trim().toLowerCase();
  if (remoteCache && expectedCache && remoteCache !== expectedCache) {
    return { unchanged: false, reason: 'cache-control changed' };
  }
  const remoteSha = res.headers.get('x-amz-meta-sha256')?.trim().toLowerCase();
  if (remoteSha && remoteSha === entry.sha256.toLowerCase()) {
    return { unchanged: true, reason: 'remote sha256 match' };
  }
  const rawEtag = res.headers.get('etag')?.trim().replace(/^"|"$/g, '').toLowerCase();
  if (rawEtag && !rawEtag.includes('-')) {
    const localMd5 = await hashFileStream(absPath, 'md5');
    if (rawEtag === localMd5) {
      return { unchanged: true, reason: 'remote etag match' };
    }
  }
  return { unchanged: false, reason: 'checksum changed' };
}

async function uploadSinglePart(config, bucket, entry, absPath) {
  const body = fs.readFileSync(absPath);
  const res = await signedFetch(config, {
    method: 'PUT',
    bucket,
    key: entry.object_key,
    headers: {
      'content-type': entry.content_type,
      'cache-control': entry.cache_control,
      'content-length': String(body.byteLength),
      'x-amz-meta-sha256': entry.sha256,
    },
    body,
    payloadHash: entry.sha256,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`PUT ${bucket}/${entry.object_key} failed: HTTP ${res.status} ${text.slice(0, 240)}`);
  }
}

async function uploadMultipart(config, bucket, entry, absPath) {
  const initRes = await signedFetch(config, {
    method: 'POST',
    bucket,
    key: entry.object_key,
    query: { uploads: '' },
    headers: {
      'content-type': entry.content_type,
      'cache-control': entry.cache_control,
      'x-amz-meta-sha256': entry.sha256,
    },
  });
  if (!initRes.ok) {
    const text = await initRes.text().catch(() => '');
    throw new Error(`Initiate multipart ${bucket}/${entry.object_key} failed: HTTP ${initRes.status} ${text.slice(0, 240)}`);
  }
  const initXml = await initRes.text();
  const uploadIdMatch = initXml.match(/<UploadId>([^<]+)<\/UploadId>/);
  if (!uploadIdMatch) {
    throw new Error(`Initiate multipart ${bucket}/${entry.object_key}: missing UploadId`);
  }
  const uploadId = uploadIdMatch[1];
  const completed = [];
  const fd = fs.openSync(absPath, 'r');
  try {
    let partNumber = 1;
    let offset = 0;
    while (offset < entry.byte_size) {
      const length = Math.min(MULTIPART_PART_BYTES, entry.byte_size - offset);
      const buffer = Buffer.allocUnsafe(length);
      const bytesRead = fs.readSync(fd, buffer, 0, length, offset);
      if (bytesRead !== length) {
        throw new Error(`Short read on ${entry.source_path} at offset ${offset}: expected ${length}, got ${bytesRead}`);
      }
      const partHash = sha256HexBytes(buffer);
      const partRes = await signedFetch(config, {
        method: 'PUT',
        bucket,
        key: entry.object_key,
        query: { partNumber: String(partNumber), uploadId },
        headers: { 'content-length': String(length) },
        body: buffer,
        payloadHash: partHash,
      });
      if (!partRes.ok) {
        const text = await partRes.text().catch(() => '');
        throw new Error(`UploadPart ${partNumber} failed for ${bucket}/${entry.object_key}: HTTP ${partRes.status} ${text.slice(0, 240)}`);
      }
      const etag = partRes.headers.get('etag');
      if (!etag) throw new Error(`UploadPart ${partNumber} missing ETag for ${bucket}/${entry.object_key}`);
      completed.push({ partNumber, etag });
      offset += length;
      partNumber += 1;
    }
    const completeXml =
      `<CompleteMultipartUpload>` +
      completed.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`).join('') +
      `</CompleteMultipartUpload>`;
    const completeRes = await signedFetch(config, {
      method: 'POST',
      bucket,
      key: entry.object_key,
      query: { uploadId },
      headers: { 'content-type': 'application/xml' },
      body: Buffer.from(completeXml, 'utf8'),
    });
    if (!completeRes.ok) {
      const text = await completeRes.text().catch(() => '');
      throw new Error(`Complete multipart ${bucket}/${entry.object_key} failed: HTTP ${completeRes.status} ${text.slice(0, 240)}`);
    }
  } catch (error) {
    await signedFetch(config, {
      method: 'DELETE',
      bucket,
      key: entry.object_key,
      query: { uploadId },
    }).catch(() => {});
    throw error;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Compute upload plan (and optionally check remote HEAD or execute uploads).
 */
export async function runUploadPlan({
  manifest,
  prevManifest = null,
  root = DEFAULT_ROOT,
  scope = 'all',
  dryRun = true,
  checkRemote = false,
  env = process.env,
}) {
  const realRoot = fs.realpathSync(root);
  const selected = (manifest.assets || []).filter((item) => scope === 'all' || item.bucket_scope === scope);
  const scopes = new Set(selected.map((item) => item.bucket_scope));
  const needsConfig = !dryRun || checkRemote;
  const config = needsConfig && scopes.size ? loadR2Config(env, scopes) : null;

  const prevByKey = new Map();
  for (const item of prevManifest?.assets || []) {
    prevByKey.set(`${item.bucket_scope}:${item.object_key}`, item);
  }

  const actions = [];
  for (const entry of selected) {
    validateObjectKey(entry.object_key);
    const absPath = assertContainedPath(realRoot, entry.source_path);
    const bucketLabel = config
      ? config.buckets[entry.bucket_scope]
      : (entry.bucket_scope === 'public' ? (env.R2_BUCKET_PUBLIC || '<R2_BUCKET_PUBLIC>') : (env.R2_BUCKET_PRIVATE || '<R2_BUCKET_PRIVATE>'));
    const prev = prevByKey.get(`${entry.bucket_scope}:${entry.object_key}`);

    let action = 'UPLOAD';
    let reason = prev ? 'checksum or headers changed' : 'new asset';

    if (manifestEntryMatchesPrev(entry, prev) && !checkRemote) {
      action = 'SKIP';
      reason = 'unchanged (prev-manifest sha256 match)';
    } else if (config) {
      const remote = await remoteIsUnchanged(config, config.buckets[entry.bucket_scope], entry, absPath);
      if (remote.unchanged) {
        action = 'SKIP';
        reason = `unchanged (${remote.reason})`;
      } else {
        reason = remote.reason;
      }
    }

    if (action === 'UPLOAD' && !dryRun) {
      const currentSha = await hashFileStream(absPath, 'sha256');
      if (currentSha !== entry.sha256) {
        throw new Error(`Checksum drift detected before upload for ${entry.source_path}: expected ${entry.sha256}, got ${currentSha}`);
      }
      if (entry.byte_size > MULTIPART_THRESHOLD_BYTES) {
        await uploadMultipart(config, config.buckets[entry.bucket_scope], entry, absPath);
      } else {
        await uploadSinglePart(config, config.buckets[entry.bucket_scope], entry, absPath);
      }
    }

    actions.push({
      action,
      reason,
      bucket: bucketLabel,
      bucket_scope: entry.bucket_scope,
      object_key: entry.object_key,
      source_path: entry.source_path,
      byte_size: entry.byte_size,
      content_type: entry.content_type,
      cache_control: entry.cache_control,
      sha256: entry.sha256,
      mode: entry.byte_size > MULTIPART_THRESHOLD_BYTES ? 'multipart' : 'single-part',
    });
  }

  const uploads = actions.filter((a) => a.action === 'UPLOAD');
  const skips = actions.filter((a) => a.action === 'SKIP');
  return {
    dry_run: dryRun,
    scope,
    summary: {
      total_files: actions.length,
      upload_files: uploads.length,
      upload_bytes: uploads.reduce((sum, a) => sum + a.byte_size, 0),
      skip_files: skips.length,
      skip_bytes: skips.reduce((sum, a) => sum + a.byte_size, 0),
    },
    actions,
  };
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function parseArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    scope: 'all',
    manifest: null,
    prevManifest: null,
    dryRun: false,
    checkRemote: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--check-remote') opts.checkRemote = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--scope') opts.scope = argv[++i];
    else if (arg === '--manifest') opts.manifest = argv[++i];
    else if (arg === '--prev-manifest') opts.prevManifest = argv[++i];
    else if (arg === '--root') opts.root = path.resolve(argv[++i]);
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`unknown option: ${arg}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        'Usage: node scripts/upload-r2.mjs [--dry-run] [--check-remote] [--scope all|public|private] [--manifest file.json] [--prev-manifest file.json] [--json] [--root dir]\n'
      );
      process.exit(0);
    }
    const manifest = opts.manifest
      ? JSON.parse(fs.readFileSync(path.resolve(opts.manifest), 'utf8'))
      : await buildManifest({ root: opts.root, scope: opts.scope });
    const prevManifest = opts.prevManifest
      ? JSON.parse(fs.readFileSync(path.resolve(opts.prevManifest), 'utf8'))
      : null;
    const result = await runUploadPlan({
      manifest,
      prevManifest,
      root: opts.root,
      scope: opts.scope,
      dryRun: opts.dryRun,
      checkRemote: opts.checkRemote,
    });
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      const modeLabel = result.dry_run ? 'DRY-RUN' : 'UPLOADED';
      process.stdout.write(`R2 ${modeLabel} plan (scope=${result.scope})\n`);
      for (const item of result.actions) {
        process.stdout.write(
          `  ${item.action.padEnd(6)} [${item.bucket_scope}] ${item.bucket}/${item.object_key} (${formatMiB(item.byte_size)}, ${item.mode}) | ${item.content_type} | Cache-Control: ${item.cache_control} | sha256=${item.sha256.slice(0, 12)} | ${item.reason}\n`
        );
      }
      process.stdout.write(
        `Summary: ${result.summary.upload_files} to upload (${formatMiB(result.summary.upload_bytes)}), ${result.summary.skip_files} skipped (${formatMiB(result.summary.skip_bytes)})\n`
      );
    }
  } catch (error) {
    process.stderr.write(`error: ${error && error.message ? error.message : error}\n`);
    process.exit(1);
  }
}
