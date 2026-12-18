# Living Atlas v5 real-data assets

The v5 living-atlas stage (`living-atlas/`) loads these real-data assets from
`living-atlas/src/assets/`. The frozen legacy v4 page (`act-1/`) keeps its own
original committed assets and is never modified by these scripts.

| Asset | Used for | Format |
|---|---|---|
| `living-atlas/src/assets/dem.png` | SRTM elevation grid for the Three.js terrain | 256 x 184 grayscale PNG |
| `living-atlas/src/assets/basemap.jpg` | OpenStreetMap underlay for 3D terrain and SVG fallback | 1600 x 1150 JPEG |
| `living-atlas/src/assets/nurhaci.webp` | Main-character portrait | 600 px wide WebP |
| `living-atlas/src/assets/dem-hi.png` | High-resolution stage elevation | 1536 x 1104 grayscale PNG |
| `living-atlas/src/assets/water-mask.png` | Sea mask on the same high-res grid | 1536 x 1104 grayscale PNG |

`tools/fetch_assets.py` rebuilds the base assets from public sources (and with
`--hi` the two high-res stage assets); `tools/verify_assets.py` checks the DEMs
against known real-world elevations and checks the water mask. Preview images
are optional and skipped by the verifier when absent.
Neither script modifies `act-1/` or `act-1/index.html`; preview PNGs in `tools/`
are generated for eyeballing only and are gitignored.

## Quick start

Requirements: Python 3.9+, Pillow, numpy, requests.

```bash
python -m pip install pillow numpy requests   # only if missing
python tools/fetch_assets.py                  # rebuild base assets (dem / basemap / portrait)
python tools/fetch_assets.py --hi             # rebuild high-res dem-hi + water-mask
python tools/verify_assets.py                 # spot-check elevations + water mask
```

Tested with Python 3.12.12, Pillow 12.1.1, numpy 2.4.2, requests 2.32.5 on
Windows 11.

Useful flags:

```bash
python tools/fetch_assets.py --refresh        # ignore tile cache, re-download
python tools/fetch_assets.py --dem-zoom 9     # finer source sampling (slower)
python tools/fetch_assets.py --basemap-zoom 9 # finer OSM basemap (slower)
python tools/fetch_assets.py --hi             # build ONLY dem-hi + water-mask
python tools/fetch_assets.py --hi --hi-zoom 10
```

`--hi` is deliberately separate: it writes only the two new 1536 x 1104 PNGs and
`tools/preview_hillshade_hi.png`, and never rewrites `dem.png`, `basemap.jpg` or
`nurhaci.webp`. The first high-res run downloads 609 z=10 Terrarium tiles; later
runs reuse `tools/.cache/`.

## Outputs

| File | Dimensions | Bytes |
|---|---:|---:|
| `living-atlas/src/assets/dem.png` | 256 x 184, mode L | 21,341 |
| `living-atlas/src/assets/basemap.jpg` | 1600 x 1150, RGB | 443,474 |
| `living-atlas/src/assets/nurhaci.webp` | 600 x 824, RGB, q=85 | 130,432 |
| `tools/preview_hillshade.png` (ignored) | 1024 x 736, RGB | 345,495 |
| `living-atlas/src/assets/dem-hi.png` | 1536 x 1104, mode L | 555,985 |
| `living-atlas/src/assets/water-mask.png` | 1536 x 1104, mode L, 0/255 | 6,780 |
| `tools/preview_hillshade_hi.png` (ignored) | 1536 x 1104, RGB | 1,767,598 |

`dem-hi.png` is **555,985 bytes**, well under the ~1.5 MB base64-inlining
budget. No palette fallback or extra quantisation was needed, so all 256
elevation levels and full detail are preserved.

## Frame constants

These must stay in sync with `GEO`, `DEM_W`, `DEM_H` and `px()` in
`act-1/index.html`, the v5 `living-atlas/src/data/geo.js`, and the build
constants in both scripts.

| Constant | Value |
|---|---|
| Longitude | 118.6 E .. 128.4 E |
| Latitude | 39.2 N .. 44.4 N |
| DEM grid | 256 x 184 |
| Hi-res grid | 1536 x 1104 |
| Elevation encoding | `byte = round(clamp(elev_m, 0, 2800) / 2800 * 255)` |
| Decode in page | `byte / 255 * 2800` |
| Pixel-centre mapping | `lon = 118.6 + (x/(W-1)) * 9.8`; `lat = 44.4 - (y/(H-1)) * 5.2` |

The page samples the grid bilinearly at pixel centres, so the DEM is baked with
the same convention: the first and last pixel centres sit exactly on the frame
edges.

## How the DEM is built

1. Download Terrarium terrain tiles at zoom 8. For this frame that is
   `x=212..219`, `y=92..97` (48 tiles) from
   `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`.
2. Decode each RGB tile exactly as documented:
   `elevation_m = (R * 256 + G + B / 256) - 32768`.
3. Mosaic the tiles (2048 x 1536 px), then area-average the source pixels that
   fall inside each of the 256 x 184 output cells. This is an average, not a
   point sample, which avoids aliasing the Changbai crest.
4. Clamp to 0..2800 m, quantise to 0..255, save as 8-bit grayscale PNG.

Zoom 8 gives about 7x the sampling density of the output grid (0.0055 deg/px
source vs 0.0384 deg/px output in longitude). `--dem-zoom 9` gives about 15x.

## High-resolution stage assets (`--hi`)

`dem-hi.png` is the base for the new close-up 3D stage. It uses the **same**
frame and the **same** elevation encoding as `dem.png`:

```text
byte = round(clamp(elev_m, 0, 2800) / 2800 * 255)
elev_m = byte / 255 * 2800
```

so existing decode helpers can be reused unchanged. Only the grid resolution
differs.

1. Download Terrarium tiles at **zoom 10**. For this frame that is
   `x=849..877`, `y=370..390` (**609 tiles**), mosaic 7424 x 5376 px.
   Zoom 10 gives ~0.00137 deg/px in longitude, about **4.6x** the 1536-grid
   density and far above the 2x minimum.
2. Decode the same way: `(R*256 + G + B/256) - 32768`.
3. Area-average the source pixels into each 1536 x 1104 cell. The output row
   loop uses a 1-D summed-area table per row, avoiding a 2-D integral image of
   ~320 MB at this zoom. No point sampling, so the Changbai crest is not
   aliased.
4. Save 8-bit grayscale PNG. If it exceeds 1,500,000 bytes (the base64-inlining
   budget), the script retries a **lossless** 256-grey palette PNG with the
   exact same byte values; it never blurs or quantises the elevations further.

**Edge coverage:** the frame sits inside the z=10 tile rectangle with at least
87 source pixels of margin on every side (left 87.6, right 195.6, top 192.0,
bottom 95.5). The area-average windows therefore stay inside the mosaic, and
**no extra edge tiles were needed**. The code asserts this and fails loudly if a
future zoom/grid combination would clip.

`water-mask.png` uses the same 1536 x 1104 pixel grid:

- `255` where the area-averaged raw elevation is `<= 0 m` (sea/open water),
- `0` on land.

A shader can sample both textures with identical UVs. The verifier checks the
dimensions and the UV mapping explicitly.

The high-res preview is `tools/preview_hillshade_hi.png` (1536 x 1104).

## How the basemap is built

1. Download OpenStreetMap standard raster tiles at zoom 8 for the same tile
   range (48 tiles) from `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
   Fallbacks are `a.tile.openstreetmap.org` and `tile.openstreetmap.de`.
2. Mosaic the tiles in Web Mercator.
3. Reproject to linear latitude and resample to exactly 1600 x 1150 px, so the
   image lines up with the DEM and with the SVG `<image ... preserveAspectRatio="none">`.
4. Save as progressive JPEG, quality 88.

## Portrait source and licence

- File: `清 佚名 《清太祖天命皇帝朝服像》 1361x1869.jpg`
- Page: <https://commons.wikimedia.org/wiki/File:%E6%B8%85_%E4%BD%9A%E5%90%8D_%E3%80%8A%E6%B8%85%E5%A4%AA%E7%A5%96%E5%A4%A9%E5%91%BD%E7%9A%87%E5%B8%9D%E6%9C%9D%E6%9C%8D%E5%83%8F%E3%80%8B_1361x1869.jpg>
- Original URL:
  <https://upload.wikimedia.org/wikipedia/commons/f/fa/%E6%B8%85_%E4%BD%9A%E5%90%8D_%E3%80%8A%E6%B8%85%E5%A4%AA%E7%A5%96%E5%A4%A9%E5%91%BD%E7%9A%87%E5%B8%9D%E6%9C%9D%E6%9C%8D%E5%83%8F%E3%80%8B_1361x1869.jpg>
- Licence: **Public domain** (PD-old / PD-China). Wikimedia Commons metadata:
  `LicenseShortName: Public domain`, `Copyrighted: False`. Original held by the
  Palace Museum, Beijing (故宫博物院).
- Processing: downloaded at 1361 x 1869, resized with Lanczos to 600 x 824,
  saved as WebP quality 85.

The script carries a Commons `Referer`; `Special:FilePath...?width=600` is used
as a fallback if `upload.wikimedia.org` rate-limits (HTTP 429).

## Licences and attribution

Elevation

- Terrain Tiles (Terrarium PNG), by Mapzen / AWS Open Data:
  <https://github.com/tilezen/joerd>
- Required attribution for this region: SRTM and GMTED2010 terrain data courtesy
  of the U.S. Geological Survey; global ETOPO1 terrain data from NOAA.
  Full list: <https://github.com/tilezen/joerd/blob/master/docs/attribution.md>
- SRTM and GMTED2010 are public domain; ETOPO1 is public domain.

Basemap

- © OpenStreetMap contributors, **ODbL 1.0**:
  <https://www.openstreetmap.org/copyright>
- The script fetches one 48-tile mosaic, sleeps 0.25 s between network requests,
  sends the User-Agent `storytelling-map/0.1 (local dev; contact: none)`, and
  caches tiles. Do not run it in a loop against the public tile servers.

Portrait

- Public domain, see above.

`act-1/index.html` already carries SRTM / OpenStreetMap attribution in its
footer and legend; keep it there.

## Verification (last run 2026-11-25)

`python tools/verify_assets.py` decodes both `dem.png` and `dem-hi.png` with
the exact bilinear `elevAt()` logic from `index.html` and compares the same six
known places with the same tolerances.

### Base `dem.png` (256 x 184)

| Location | lon, lat | Expected | Actual | Diff | Tolerance | Result |
|---|---|---:|---:|---:|---:|---|
| Shenyang 沈阳 | 123.43 E, 41.80 N | 54 m | 51 m | -3 | ±80 | PASS |
| Fushun 抚顺 | 123.96 E, 41.88 N | 82 m | 91 m | +9 | ±80 | PASS |
| Hetu Ala 赫图阿拉 | 124.83 E, 41.72 N | 279 m | 317 m | +38 | ±80 | PASS |
| Sarhu 萨尔浒 | 124.10 E, 41.83 N | 173 m | 162 m | -11 | ±80 | PASS |
| Changbai 长白山主峰区 | 128.08 E, 42.00 N | 2200–2400 m | 2321 m | in range | ±250 | PASS |
| Ningyuan 宁远/兴城 | 120.72 E, 40.62 N | 12 m | 14 m | +2 | ±80 | PASS |

Sea checks: Liaodong Bay (121.60 E, 40.10 N) = 0 m; Yellow Sea
(123.00 E, 39.60 N) = 0 m.

DEM statistics: min 0 m, max 2361 m, mean 366 m, 12.2% of cells at or below 2 m.
The raw source mosaic peaks at 2687 m; cell averaging brings the Changbai grid
value to 2321 m, consistent with the known ~2200–2400 m area value.

### High-res `dem-hi.png` (1536 x 1104)

Built from Terrarium **z=10**, tiles `x=849..877`, `y=370..390` (**609
tiles**; 607 from the primary S3 host and 2 from the AWS fallback alias).
Raw mosaic 7424 x 5376 px, elevation range -4149..3644 m. The decoded grid has
min 0 m, max 2635 m, mean 366 m.

| Location | lon, lat | Expected | Hi-res actual | Diff | Tolerance | Result |
|---|---|---:|---:|---:|---:|---|
| Shenyang 沈阳 | 123.43 E, 41.80 N | 54 m | 55 m | +1 | ±80 | PASS |
| Fushun 抚顺 | 123.96 E, 41.88 N | 82 m | 82 m | 0 | ±80 | PASS |
| Hetu Ala 赫图阿拉 | 124.83 E, 41.72 N | 279 m | 295 m | +16 | ±80 | PASS |
| Sarhu 萨尔浒 | 124.10 E, 41.83 N | 173 m | 156 m | -17 | ±80 | PASS |
| Changbai 长白山主峰区 | 128.08 E, 42.00 N | 2200–2400 m | 2352 m | in range | ±250 | PASS |
| Ningyuan 宁远/兴城 | 120.72 E, 40.62 N | 12 m | 11 m | -1 | ±80 | PASS |

### `water-mask.png` (1536 x 1104)

Values are exactly `{0, 255}`; 10.2% of cells are water. The two hi-res PNGs
have identical dimensions, and the verifier confirms identical UV mapping at
eight sample coordinates.

| Location | lon, lat | Mask | dem-hi | Expected | Result |
|---|---|---:|---:|---:|---|
| Liaodong Bay 辽东湾 | 121.60 E, 40.10 N | 255 | 0 m | 255 (water) | PASS |
| Yellow Sea 黄海 | 123.00 E, 39.60 N | 255 | 0 m | 255 (water) | PASS |
| Shenyang 沈阳 | 123.43 E, 41.80 N | 0 | 55 m | 0 (land) | PASS |
| Hetu Ala 赫图阿拉 | 124.83 E, 41.72 N | 0 | 295 m | 0 (land) | PASS |

`tools/preview_hillshade.png` (1024 x 736) and
`tools/preview_hillshade_hi.png` (1536 x 1104) are tinted shaded-relief
renderings for visual inspection. The hi-res preview shows a smooth Liaodong
coastline, the Liaodong peninsula, the Yalu estuary, the Liao plain and the
Changbai crest with much finer ridges than the 256 px base.

## Files

| File | Purpose |
|---|---|
| `tools/fetch_assets.py` | Downloads, bakes and saves base + high-res assets |
| `tools/verify_assets.py` | Structural checks, six elevation spot checks, water mask |
| `tools/preview_hillshade.png` | Base 1024 x 736 shaded-relief preview |
| `tools/preview_hillshade_hi.png` | High-res 1536 x 1104 shaded-relief preview |
| `tools/.cache/` | Tile/portrait cache (git-ignored, ~39 MB after `--hi`, safe to delete) |
