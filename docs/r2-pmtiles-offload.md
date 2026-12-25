# Cloudflare R2 Offload Pipeline (PMTiles, Rasters & Raw Caches)

> **Status:** Ready to upload — **Cloudflare R2 is not yet enabled** on the account (`code: 10042: Please enable R2 through the Cloudflare Dashboard.`).
> No live bucket was created, billing was not modified, and all existing local builds and CI checks remain 100% offline by default.

## 1. Asset Inventory & Sizing Audit

Snapshot taken from `D:\Documents\GitHub\storytelling-map` on branch `main` (46 registered datasets: 1 `pmtiles`, 6 `raster` with 3 projection variants each, 39 `geojson`).

### Summary by Classification

| Classification | Scope | Files | Total Size | Notes |
| --- | --- | ---: | ---: | --- |
| **Offload to Public R2** | Registered redistributable `pmtiles` + `raster` (+ projection variants) | 19 | **19.14 MiB** (20,068,289 B) | Served directly to MapLibre via HTTP Range requests (`pmtiles://`) and CORS `crossOrigin="anonymous"`; zero egress fees, immutable 1-year caching. |
| **Archive to Private R2** | `atlas-data/.cache/` raw source caches (excluding 5 temp/test files) | 41 | **1,595.65 MiB** (1,673,159,962 B) | Already gitignored. Offloads bulky raw downloads (`IHFC_2024_GHFDB.dbf`, `gogi-basins-raw.geojson`, ETOPO1 NetCDF tiles, OWID CSV, etc.) off local disk. |
| **Keep in Git** | Specs, recipes, layers, styles, engine, scripts, docs, skills, 39 registered `geojson` datasets | 39 datasets + code | **9.49 MiB** (9,955,199 B) for GeoJSON | Largest tracked GeoJSONs: `oil-gas-extraction.geojson` (2.74 MiB), `rivers-10m.geojson` (1.73 MiB). Review if any single GeoJSON exceeds 10 MiB. |
| **Keep Frozen (Untouched)** | `living-atlas/`, `chongzhen/`, `coastal-cities/index.html` archive | — | — | Special narrative cases; never rewritten or moved (`elevation.png` 1.52 MiB, `elevation.webp` 1.13 MiB, `palace-*.webp`, `nurhaci.webp`, `dem-hi.png`). |
| **Local Cleanup Candidates** | Gitignored QA runs, build outputs, terrain cache, partial downloads | — | **~2.31 GiB** | **Not deleted and not uploaded** — listed in §6 for optional manual cleanup. |

### Public R2 Assets (19 files · 19.14 MiB)

All 19 assets pass `license.redistributable === true` in `atlas-data/registry.json` and receive `Cache-Control: public, max-age=31536000, immutable`.
Dated `.pmtiles` keeps its clean filename; unhashed rasters receive a 16-hex SHA-256 fingerprint before the extension (and before `.equirectangular` / `.equal-area`).

| Dataset ID | Object Key | Bytes | Content-Type | SHA-256 (12) |
| --- | --- | ---: | --- | --- |
| `me-region-protomaps` | `datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles` | 16,547,313 | `application/vnd.pmtiles` | `677edfbedb42` |
| `world-bathymetry` | `datasets/europe/bathymetry-world.63035f2a94b9a854.webp` | 557,916 | `image/webp` | `63035f2a94b9` |
| `world-bathymetry` | `datasets/europe/bathymetry-world.1c3cb7d2772b6e90.equal-area.webp` | 543,786 | `image/webp` | `1c3cb7d2772b` |
| `world-bathymetry` | `datasets/europe/bathymetry-world.21b985060be01678.equirectangular.webp` | 494,542 | `image/webp` | `21b985060be0` |
| `world-night-lights` | `datasets/global-layers/night-lights.d1683508a314daf3.equal-area.webp` | 232,376 | `image/webp` | `d1683508a314` |
| `world-night-lights` | `datasets/global-layers/night-lights.85a150c986017299.webp` | 210,750 | `image/webp` | `85a150c98601` |
| `europe-bathymetry` | `datasets/europe/bathymetry-europe.3e83c493074be9d8.webp` | 200,718 | `image/webp` | `3e83c493074b` |
| `europe-bathymetry` | `datasets/europe/bathymetry-europe.68a31e062a644bd3.equal-area.webp` | 186,216 | `image/webp` | `68a31e062a64` |
| `europe-heatflow` | `datasets/europe/heatflow-europe.40188732d9d20381.webp` | 168,478 | `image/webp` | `40188732d9d2` |
| `europe-bathymetry` | `datasets/europe/bathymetry-europe.adaeff5ff4786980.equirectangular.webp` | 158,522 | `image/webp` | `adaeff5ff478` |
| `world-night-lights` | `datasets/global-layers/night-lights.8fe39b7e4cc6a5fb.equirectangular.webp` | 157,482 | `image/webp` | `8fe39b7e4cc6` |
| `europe-heatflow` | `datasets/europe/heatflow-europe.c031fd55170878b9.equal-area.webp` | 154,774 | `image/webp` | `c031fd551708` |
| `europe-heatflow` | `datasets/europe/heatflow-europe.021606a3149b4a63.equirectangular.webp` | 141,768 | `image/webp` | `021606a3149b` |
| `china-coast-bathymetry` | `datasets/coastal-china/bathymetry-china-coast.741da7e1f27a8b27.equal-area.webp` | 100,548 | `image/webp` | `741da7e1f27a` |
| `china-coast-bathymetry` | `datasets/coastal-china/bathymetry-china-coast.6f6020cb3e70456b.webp` | 76,164 | `image/webp` | `6f6020cb3e70` |
| `china-coast-bathymetry` | `datasets/coastal-china/bathymetry-china-coast.9ce40f58771f00af.equirectangular.webp` | 71,900 | `image/webp` | `9ce40f58771f` |
| `world-tz-shallow-water` | `datasets/global-oil-gas/tz-shallow-water.cfd54258301c2a9c.webp` | 22,230 | `image/webp` | `cfd54258301c` |
| `world-tz-shallow-water` | `datasets/global-oil-gas/tz-shallow-water.c5d2111fa705c8c1.equirectangular.webp` | 21,608 | `image/webp` | `c5d2111fa705` |
| `world-tz-shallow-water` | `datasets/global-oil-gas/tz-shallow-water.589eed0af46c5e49.equal-area.webp` | 21,198 | `image/webp` | `589eed0af46c` |

### Largest Private R2 Archive Assets (41 files · 1,595.65 MiB)

All private objects use `Cache-Control: private, max-age=0, no-store`. Files > 64 MiB automatically upload via **S3 Multipart Upload** (64 MiB chunks with per-part SHA-256 signing and abort-on-error).

| Object Key | Bytes | Size (MiB) | Content-Type | Upload Mode | SHA-256 (12) |
| --- | ---: | ---: | --- | --- | --- |
| `cache/europe-atlas/ihfc/IHFC_2024_GHFDB.dbf` | 1,502,955,308 | 1,433.33 | `application/octet-stream` | `multipart` | `6b944db47e27` |
| `cache/global-oil-gas/gogi-basins-raw.geojson` | 61,676,985 | 58.82 | `application/geo+json` | `single-part` | `f9376f9dd1c0` |
| `cache/global-layers/owid-co2-data.csv` | 15,242,657 | 14.54 | `text/csv; charset=utf-8` | `single-part` | `300fb68fe6b0` |
| `cache/europe-atlas/etopo1-europe-1min.nc` | 12,959,592 | 12.36 | `application/x-netcdf` | `single-part` | `91b4c0983c0c` |
| `cache/global-oil-gas/goget_map_2026-03.geojson` | 12,620,640 | 12.04 | `application/geo+json` | `single-part` | `a91682aff0a6` |
| `cache/rivers/ne_10m_rivers.geojson` | 7,307,743 | 6.97 | `application/geo+json` | `single-part` | `bb854a900ecb` |
| `cache/europe-atlas/ihfc-r2024.rar` | 4,860,205 | 4.64 | `application/octet-stream` | `single-part` | `c4745afac086` |

**Exact SHA-256 duplicates detected inside `atlas-data/.cache/`** (kept intact locally; safe to deduplicate manually later):
- `3e458fc036ad`: `coastal-china/ne_50m_admin_0_countries.geojson` ≡ `europe-atlas/ne_50m_admin_0_countries.geojson` (3,083,490 B each)
- `dc8319e26b8f`: `europe-atlas/etopo1-world-02deg.nc` ≡ `europe-atlas/etopo_world_02.nc` (2,982,596 B each)

**Excluded temp/test files (5, skipped automatically by `scripts/r2-manifest.mjs`)**:
- `atlas-data/.cache/europe-atlas/etopo1-world-bathy-01deg-lon3.nc.part` (2.00 MiB incomplete download)
- `atlas-data/.cache/global-layers/search1.txt`, `search2.txt`
- `atlas-data/.cache/global-oil-gas/shallow-test-False.webp`, `shallow-test-True.webp`

*(Note: tracked build outputs under `coastal-cities/atlas/data/shared/*.webp` and `global-oil-gas/data/*.webp` are already committed duplicates of the 6 registered raster datasets for zero-external-request static hosting; they are not re-uploaded separately.)*

---

## 2. Pipeline Files

| File | Purpose |
| --- | --- |
| `atlas-engine/src/engine/asset-url.mjs` | Pure, zero-dependency helpers: `normalizeAssetBaseUrl`, `validateObjectKey`, `isImmutableAssetName`, `cacheControlForAsset`, `contentTypeForPath`, `publicObjectKeyForDatasetPath`, `resolvePublicAssetUrl`. |
| `atlas-engine/src/engine/build.mjs` | Optional `ATLAS_ASSET_BASE_URL` (or `opts.assetBaseUrl`) override for `pmtiles` basemaps and `raster` layers (+ projection variants). Enforces `license.redistributable === true` when set; **defaults to unset (100% identical local `./data/...` output)**. |
| `scripts/r2-manifest.mjs` | Deterministic SHA-256 manifest generator (streaming hash, strict path containment / symlink escape rejection, sorted by `(bucket_scope, object_key)`, no timestamps). |
| `scripts/upload-r2.mjs` | Zero-dependency AWS SigV4 (`region=auto`, `service=s3`) uploader with `--dry-run`, `--prev-manifest` and remote `HEAD` (`x-amz-meta-sha256` / single-part `ETag`) skip checks, TOCTOU SHA-256 verification, and 64 MiB multipart upload for large files. |
| `cors-pmtiles.json` | Cloudflare R2 CORS config in `wrangler r2 bucket cors set` schema (`GET`, `HEAD`; exposes `Accept-Ranges`, `Content-Range`, `Content-Length`, `ETag`, `Content-Type`; strict origins — no `*` and no `localhost:*` port wildcard). |
| `atlas-engine/tests/r2-offload.test.mjs` | Unit tests covering MIME types, traversal rejection, immutable Cache-Control, manifest determinism, `--dry-run` / `--prev-manifest` skip checks, SigV4 header format, missing-env failure, `cors-pmtiles.json`, and `ATLAS_ASSET_BASE_URL` builds. |

---

## 3. Activation Guide (Once R2 Is Enabled)

### Step 1 — Enable R2 & Create Buckets
1. In the **Cloudflare Dashboard**, go to **R2 Object Storage** and enable R2.
2. Create the buckets:
   ```powershell
   wrangler r2 bucket create storytelling-map-public
   wrangler r2 bucket create storytelling-map-private   # optional, for raw caches
   ```
3. Bind a custom domain (e.g., `tiles.zhihaol.eu.org` or `files.zhihaol.eu.org`) to **`storytelling-map-public`** under *Settings → Custom Domains*. Keep **`storytelling-map-private`** private (no custom domain, no `r2.dev` public URL).

### Step 2 — Apply CORS Policy to the Public Bucket
```powershell
wrangler r2 bucket cors set storytelling-map-public --file cors-pmtiles.json
```
> If pasting directly into the Cloudflare Dashboard CORS JSON editor (S3-style array syntax), convert `rules[0].allowed.{origins,methods,headers}` / `exposeHeaders` / `maxAgeSeconds` to `[{ "AllowedOrigins": [...], "AllowedMethods": [...], "AllowedHeaders": [...], "ExposeHeaders": [...], "MaxAgeSeconds": 86400 }]`. Do **not** use `http://localhost:*` (S3/R2 validators reject port wildcards); add explicit dev ports as needed.

### Step 3 — Create a Scoped R2 API Token & Export Env Vars
In **R2 → Manage R2 API Tokens**, create a token with **Object Read & Write** scoped only to `storytelling-map-public` and `storytelling-map-private`.

**PowerShell:**
```powershell
$env:R2_ACCOUNT_ID        = "<32-hex-cloudflare-account-id>"
$env:R2_ACCESS_KEY_ID     = "<r2-access-key-id>"
$env:R2_SECRET_ACCESS_KEY = "<r2-secret-access-key>"
$env:R2_BUCKET_PUBLIC     = "storytelling-map-public"
$env:R2_BUCKET_PRIVATE    = "storytelling-map-private"
```

**Bash:**
```bash
export R2_ACCOUNT_ID="<32-hex-cloudflare-account-id>"
export R2_ACCESS_KEY_ID="<r2-access-key-id>"
export R2_SECRET_ACCESS_KEY="<r2-secret-access-key>"
export R2_BUCKET_PUBLIC="storytelling-map-public"
export R2_BUCKET_PRIVATE="storytelling-map-private"
```

### Step 4 — Generate Manifest, Dry-Run, and Upload
```powershell
# 1) Generate deterministic manifest (stored in gitignored atlas-output/)
node scripts/r2-manifest.mjs --scope all --out atlas-output/r2-manifest.json

# 2) Review exact upload plan offline (zero network calls)
node scripts/upload-r2.mjs --dry-run --manifest atlas-output/r2-manifest.json

# 3) Optional: preview remote skips once credentials are set
node scripts/upload-r2.mjs --dry-run --check-remote --manifest atlas-output/r2-manifest.json

# 4) Upload public assets first (19 files · 19.14 MiB)
node scripts/upload-r2.mjs --scope public --manifest atlas-output/r2-manifest.json

# 5) Optional: archive raw caches to private bucket (41 files · 1,595.65 MiB, multipart for >64 MiB)
node scripts/upload-r2.mjs --scope private --manifest atlas-output/r2-manifest.json
```

### Step 5 — Verify HTTP `206 Partial Content` & CORS Headers
```bash
curl -sI -X GET \
  -H "Origin: https://liuh886.github.io" \
  -H "Range: bytes=0-127" \
  "https://tiles.zhihaol.eu.org/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles"
```
Confirm the response includes:
- `HTTP/2 206` (Partial Content)
- `Accept-Ranges: bytes`
- `Content-Range: bytes 0-127/16547313`
- `Content-Type: application/vnd.pmtiles`
- `Cache-Control: public, max-age=31536000, immutable`
- `Access-Control-Allow-Origin: https://liuh886.github.io`
- `Access-Control-Expose-Headers` containing `Accept-Ranges`, `Content-Range`, `Content-Length`, `ETag`

Also confirm a `pmtiles://` header read (`PMTiles` magic bytes `50 4d 54 69 6c 65 73` = `"PMTiles"`).

---

## 4. Building Map Atlas Against R2 (Optional)

Default builds (`ATLAS_ASSET_BASE_URL` unset) stay 100% offline with local `./data/` files, so all CI checks, `scripts/package-atlas.mjs`, and `atlas qa` remain completely unchanged.

To emit a lightweight web build referencing public R2 URLs (no `.pmtiles` or `.webp` copied into `web/data/`):

```powershell
$env:ATLAS_ASSET_BASE_URL = "https://tiles.zhihaol.eu.org"
node atlas-engine/bin/atlas.mjs build atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output/r2-preview
node atlas-engine/bin/atlas.mjs build atlas-engine/specs/pilots/europe-tz.spec.json --out atlas-output/r2-preview
Remove-Item Env:ATLAS_ASSET_BASE_URL
```

Notes:
- `build.mjs` validates local source checksums first and refuses to emit public R2 URLs for any dataset where `license.redistributable !== true`.
- `bathymetry-lut.js` already sets `img.crossOrigin = 'anonymous'`, so WebGL LUT shading works cross-origin once `cors-pmtiles.json` is applied.
- Do **not** set `ATLAS_ASSET_BASE_URL` when running `scripts/package-atlas.mjs` (offline bundle mode requires `./data/...` paths).

---

## 5. Verification

```powershell
npm test --prefix atlas-engine
node scripts/verify-release.mjs --quick
python -m unittest discover -s atlas-data/tests -p 'test_*.py'
```

---

## 6. Safe Local Cleanup Candidates (Manual Only)

None of the paths below were deleted. Once raw caches are archived to Private R2 (or when disk space is needed), these gitignored paths are safe to prune manually:

| Path | Size | Regenerable? |
| --- | ---: | --- |
| `living-atlas/qa/runs/` (50 runs) | 1,711.15 MiB | Yes (`npm run qa` inside `living-atlas/`) |
| `atlas-output/` (old `gate-*`, `upgrade*`, `verified-png-*`, `releases/`, debug PNGs) | 622.21 MiB | Yes (`atlas build` / `scripts/package-atlas.mjs`) |
| `tools/.cache/` | 37.0 MiB | Yes (terrain pipeline) |
| `atlas-data/.cache/europe-atlas/etopo1-world-bathy-01deg-lon3.nc.part` | 2.00 MiB | Incomplete download |
| `atlas-data/.cache/europe-atlas/etopo_world_02.nc` | 2.84 MiB | Exact SHA-256 duplicate of `etopo1-world-02deg.nc` |
| `atlas-data/.cache/coastal-china/ne_50m_admin_0_countries.geojson` | 2.94 MiB | Exact SHA-256 duplicate of `europe-atlas/ne_50m_admin_0_countries.geojson` |
| `atlas-data/.cache/` (remaining raw archives) | ~1.55 GiB | Only prune **after** Private R2 archive upload & verification |
