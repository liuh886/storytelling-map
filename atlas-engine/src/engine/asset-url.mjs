const HEX_HASH_RE = /^[0-9a-f]{12,64}$/i;
const DATE_STAMP_RE = /(?:^|[-_.])(20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:[-_.]|$)/;
const PROJECTION_VARIANT_SUFFIXES = ['equirectangular', 'equal-area'];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const CONTENT_TYPES = new Map([
  ['.pmtiles', 'application/vnd.pmtiles'],
  ['.webp', 'image/webp'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.tif', 'image/tiff'],
  ['.tiff', 'image/tiff'],
  ['.geojson', 'application/geo+json'],
  ['.json', 'application/json'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.nc', 'application/x-netcdf'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.dbf', 'application/octet-stream'],
  ['.shp', 'application/octet-stream'],
  ['.shx', 'application/octet-stream'],
  ['.prj', 'application/octet-stream'],
  ['.cpg', 'application/octet-stream'],
  ['.qmd', 'application/octet-stream'],
  ['.rar', 'application/octet-stream'],
  ['.zip', 'application/octet-stream'],
  ['.gpkg', 'application/geopackage+sqlite3'],
  ['.mbtiles', 'application/octet-stream'],
]);

/**
 * Extract POSIX lowercase extension including the leading dot.
 * @param {string} filePath
 */
function extnameLower(filePath) {
  const base = String(filePath || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/**
 * Map a file path to a deterministic Content-Type header value.
 * @param {string} filePath
 */
export function contentTypeForPath(filePath) {
  return CONTENT_TYPES.get(extnameLower(filePath)) || 'application/octet-stream';
}

/**
 * Validate an R2 object key or normalized relative path against traversal and invalid characters.
 * @param {string} key
 * @returns {string} normalized POSIX key
 */
export function validateObjectKey(key) {
  if (typeof key !== 'string' || !key.length) {
    throw new Error('Invalid object key: must be a non-empty string');
  }
  if (key.includes('\0') || key.includes('\\') || key.includes('?') || key.includes('#')) {
    throw new Error(`Invalid object key "${key}": contains disallowed control, backslash, query, or fragment character`);
  }
  if (key.startsWith('/') || key.endsWith('/')) {
    throw new Error(`Invalid object key "${key}": must not start or end with "/"`);
  }
  if (/^[a-zA-Z]:/.test(key)) {
    throw new Error(`Invalid object key "${key}": Windows drive prefix not allowed`);
  }
  const lower = key.toLowerCase();
  if (lower.includes('%2e') || lower.includes('%2f') || lower.includes('%5c')) {
    throw new Error(`Invalid object key "${key}": percent-encoded path separator or traversal token not allowed`);
  }
  const segments = key.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new Error(`Invalid object key "${key}": contains empty or dot path segment`);
    }
  }
  return key;
}

/**
 * Normalize and validate an optional public asset base URL (e.g. ATLAS_ASSET_BASE_URL).
 * Returns null when empty/unset so callers keep local relative paths.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalizeAssetBaseUrl(raw) {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (/\s/.test(trimmed)) {
    throw new Error(`Invalid ATLAS_ASSET_BASE_URL "${trimmed}": whitespace is not allowed`);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ATLAS_ASSET_BASE_URL "${trimmed}": not a valid URL`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Invalid ATLAS_ASSET_BASE_URL: embedded credentials are not allowed');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Invalid ATLAS_ASSET_BASE_URL: query strings and fragments are not allowed');
  }
  if (parsed.protocol === 'https:') {
    // OK
  } else if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    // OK for local testing
  } else {
    throw new Error(`Invalid ATLAS_ASSET_BASE_URL "${trimmed}": must use https:// (or http:// on localhost/127.0.0.1)`);
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

/**
 * Determine whether an asset filename is content-hashed or date-versioned (safe for immutable caching).
 * @param {string} keyOrPath
 * @returns {boolean}
 */
export function isImmutableAssetName(keyOrPath) {
  const base = String(keyOrPath || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  const ext = base.slice(dot).toLowerCase();
  const stem = base.slice(0, dot);
  const parts = stem.split('.');
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const prev = parts[parts.length - 2];
    if (HEX_HASH_RE.test(last)) return true;
    if (PROJECTION_VARIANT_SUFFIXES.includes(last.toLowerCase()) && HEX_HASH_RE.test(prev)) return true;
  }
  if (ext === '.pmtiles' && DATE_STAMP_RE.test(stem)) return true;
  return false;
}

/**
 * Return the deterministic Cache-Control header for a bucket scope and object key.
 * @param {{ bucketScope: 'public' | 'private', objectKey: string, immutable?: boolean }} opts
 */
export function cacheControlForAsset({ bucketScope, objectKey, immutable }) {
  if (bucketScope === 'private') return 'private, max-age=0, no-store';
  const isImm = immutable ?? isImmutableAssetName(objectKey);
  return isImm ? 'public, max-age=31536000, immutable' : 'public, max-age=86400, stale-while-revalidate=604800';
}

/**
 * Derive a deterministic public R2 object key from a repo-relative dataset path and SHA-256 hex digest.
 * Dated .pmtiles and already-hashed filenames keep their names; unhashed rasters receive a 16-hex SHA-256
 * fingerprint before the extension (and before any projection variant suffix such as ".equal-area").
 * @param {string} repoRelPath
 * @param {string} sha256Hex
 */
export function publicObjectKeyForDatasetPath(repoRelPath, sha256Hex) {
  const posix = String(repoRelPath || '').replaceAll('\\', '/');
  validateObjectKey(posix);
  const prefix = 'atlas-data/datasets/';
  const sub = posix.startsWith(prefix) ? posix.slice(prefix.length) : posix;
  const candidate = `datasets/${sub}`;
  if (isImmutableAssetName(candidate)) return validateObjectKey(candidate);
  const digest = String(sha256Hex || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digest)) {
    throw new Error(`Invalid sha256 digest for "${repoRelPath}"`);
  }
  const shortHash = digest.slice(0, 16);
  const slash = candidate.lastIndexOf('/');
  const dir = slash >= 0 ? candidate.slice(0, slash + 1) : '';
  const base = slash >= 0 ? candidate.slice(slash + 1) : candidate;
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return validateObjectKey(`${dir}${base}.${shortHash}`);
  const ext = base.slice(dot);
  const stem = base.slice(0, dot);
  for (const suffix of PROJECTION_VARIANT_SUFFIXES) {
    if (stem.toLowerCase().endsWith(`.${suffix}`)) {
      const innerStem = stem.slice(0, -(suffix.length + 1));
      return validateObjectKey(`${dir}${innerStem}.${shortHash}.${suffix}${ext}`);
    }
  }
  return validateObjectKey(`${dir}${stem}.${shortHash}${ext}`);
}

/**
 * Resolve a full public asset URL from normalized base URL, repo-relative path, and SHA-256 digest.
 * @param {string} baseUrl
 * @param {string} repoRelPath
 * @param {string} sha256Hex
 */
export function resolvePublicAssetUrl(baseUrl, repoRelPath, sha256Hex) {
  const normalized = normalizeAssetBaseUrl(baseUrl);
  if (!normalized) {
    throw new Error('Cannot resolve public asset URL without a base URL');
  }
  const key = publicObjectKeyForDatasetPath(repoRelPath, sha256Hex);
  const encodedKey = key.split('/').map((seg) => encodeURIComponent(seg)).join('/');
  return `${normalized}/${encodedKey}`;
}
