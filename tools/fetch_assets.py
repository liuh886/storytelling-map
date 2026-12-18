#!/usr/bin/env python3
"""
Rebuild the real-data assets used by the v5 living-atlas stage (living-atlas/src/assets/).

The legacy v4 page (act-1/) was removed on 2026-12-18; this script only writes
into living-atlas/src/assets/.

Outputs (living-atlas/src/assets/):
  dem.png        256 x 184 grayscale elevation grid.
                 Pixel value v decodes to v / 255 * 2800 metres, clamped
                 to 0..2800 m. This mirrors elevAt()/px() in index.html.
  basemap.jpg    1600 x 1150 OpenStreetMap mosaic of the same frame,
                 reprojected from Web Mercator to linear latitude so it
                 lines up with the DEM and the SVG's preserveAspectRatio=none.
  nurhaci.webp   600 px wide WebP (q=85) of the public-domain Qing court
                 portrait of Nurhaci.

Also writes:
  tools/preview_hillshade.png   1024 x 736 tinted shaded-relief preview of
                                dem.png for human eyeballing.

High-resolution stage build (python tools/fetch_assets.py --hi)
  living-atlas/src/assets/dem-hi.png    1536 x 1104 grayscale, same encoding as dem.png.
                                Built from Terrarium z=10, area-averaged.
  living-atlas/src/assets/water-mask.png 1536 x 1104 grayscale, 255 where the raw
                                average elevation is <= 0 m (sea), else 0.
  tools/preview_hillshade_hi.png  1536 x 1104 shaded-relief preview.
  This path writes only new files and never rewrites dem.png, basemap.jpg or
  nurhaci.webp.

Source data
  Elevation : Terrarium terrain tiles (Mapzen/AWS Open Data),
              https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png
              Decode: elevation_m = (R*256 + G + B/256) - 32768.
              Region is backed by SRTM / GMTED2010 courtesy U.S. Geological
              Survey; oceans from ETOPO1 (NOAA). See
              https://github.com/tilezen/joerd/blob/master/docs/attribution.md
  Basemap   : OpenStreetMap standard raster tiles,
              https://tile.openstreetmap.org/{z}/{x}/{y}.png
              (c) OpenStreetMap contributors, ODbL 1.0.
              https://www.openstreetmap.org/copyright
  Portrait  : Wikimedia Commons, File:清 佚名 《清太祖天命皇帝朝服像》 1361x1869.jpg
              https://commons.wikimedia.org/wiki/File:%E6%B8%85_%E4%BD%9A%E5%90%8D_%E3%80%8A%E6%B8%85%E5%A4%AA%E7%A5%96%E5%A4%A9%E5%91%BD%E7%9A%87%E5%B8%9D%E6%9C%9D%E6%9C%8D%E5%83%8F%E3%80%8B_1361x1869.jpg
              Public domain (PD-old / PD-China); Palace Museum, Beijing.
              Exact file URL:
              https://upload.wikimedia.org/wikipedia/commons/f/fa/%E6%B8%85_%E4%BD%9A%E5%90%8D_%E3%80%8A%E6%B8%85%E5%A4%AA%E7%A5%96%E5%A4%A9%E5%91%BD%E7%9A%87%E5%B8%9D%E6%9C%9D%E6%9C%8D%E5%83%8F%E3%80%8B_1361x1869.jpg

Politeness
  Tiles are cached under tools/.cache/ and reused on subsequent runs.
  The base build fetches a 48-tile mosaic per source; --hi fetches 609 z=10
  Terrarium tiles. Requests are sequential with a 0.25 s delay and a
  descriptive User-Agent. Do not loop this script against the public tile
  servers.

Usage
  python tools/fetch_assets.py            # build using cache where possible
  python tools/fetch_assets.py --refresh  # ignore cache and re-download
  python tools/fetch_assets.py --dem-zoom 9 --basemap-zoom 8
  python tools/fetch_assets.py --hi       # build ONLY the 1536 px stage assets
  python tools/fetch_assets.py --hi --hi-zoom 10
"""

from __future__ import annotations

import argparse
import io
import math
import sys
import time
from pathlib import Path

import numpy as np
import requests
from PIL import Image

try:  # make Chinese spot-check names print safely on Windows consoles
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

# --------------------------------------------------------------------------
# Frame of record (must match GEO in living-atlas/src/data/geo.js)
# --------------------------------------------------------------------------
LON0, LON1 = 118.6, 128.4
LAT0, LAT1 = 39.2, 44.4

DEM_W, DEM_H = 256, 184
MAX_ELEV_M = 2800.0          # index.html: px = R / 255 * 2800
DEM_ZOOM = 8                 # ~0.0055 deg/px, ~7x the 256-grid density
BASEMAP_W, BASEMAP_H = 1600, 1150
BASEMAP_ZOOM = 8             # mosaic ~2048 x 1536 px, downsampled to 1600

# High-resolution stage assets (built only with --hi; the 256 px files above
# are never rewritten by that path).
HI_W, HI_H = 1536, 1104
HI_ZOOM = 10                 # ~0.00137 deg/px, ~4.6x the 1536-grid density
HI_DEM_BUDGET_BYTES = 1_500_000  # informational; app inlines assets as base64

TILE_PX = 256
REQUEST_DELAY_S = 0.25
TIMEOUT_S = 45
USER_AGENT = "storytelling-map/0.1 (local dev; contact: none)"

REPO_ROOT = Path(__file__).resolve().parents[1]
TOOLS_DIR = Path(__file__).resolve().parent
ASSETS_DIR = REPO_ROOT / "living-atlas" / "src" / "assets"
CACHE_DIR = TOOLS_DIR / ".cache"

TERRARIUM_SOURCES = [
    "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
    "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png",
]

OSM_SOURCES = [
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "https://a.tile.openstreetmap.org/{z}/{x}/{y}.png",
    "https://tile.openstreetmap.de/{z}/{x}/{y}.png",
]

PORTRAIT_FILE = (
    "%E6%B8%85_%E4%BD%9A%E5%90%8D_%E3%80%8A%E6%B8%85%E5%A4%AA%E7%A5%96"
    "%E5%A4%A9%E5%91%BD%E7%9A%87%E5%B8%9D%E6%9C%9D%E6%9C%8D%E5%83%8F"
    "%E3%80%8B_1361x1869.jpg"
)
PORTRAIT_URLS = [
    "https://upload.wikimedia.org/wikipedia/commons/f/fa/" + PORTRAIT_FILE,
    # Fallback: Commons thumbnail service (returns up to 960 px wide).
    "https://commons.wikimedia.org/wiki/Special:FilePath/" + PORTRAIT_FILE + "?width=600",
]
PORTRAIT_URL = PORTRAIT_URLS[0]
PORTRAIT_PAGE = "https://commons.wikimedia.org/wiki/File:" + PORTRAIT_FILE
PORTRAIT_LICENSE = "Public domain (PD-old / PD-China); Palace Museum, Beijing"
WIKIMEDIA_HEADERS = {"Referer": "https://commons.wikimedia.org/"}


# --------------------------------------------------------------------------
# Tile math
# --------------------------------------------------------------------------
def lonlat_to_tile_xy(lon: float, lat: float, z: int) -> tuple[float, float]:
    """Fractional Web-Mercator tile coordinate (x, y)."""
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    r = math.radians(lat)
    y = (1.0 - math.log(math.tan(r) + 1.0 / math.cos(r)) / math.pi) / 2.0 * n
    return x, y


def tile_range(z: int) -> tuple[int, int, int, int]:
    """Inclusive tile indices covering the frame (lon0,lon1,lat0,lat1)."""
    xa, y_top = lonlat_to_tile_xy(LON0, LAT1, z)
    xb, y_bot = lonlat_to_tile_xy(LON1, LAT0, z)
    return (
        math.floor(xa),
        math.floor(xb),
        math.floor(y_top),
        math.floor(y_bot),
    )


def _mercator_y(lat: np.ndarray | float) -> np.ndarray | float:
    lat = np.clip(lat, -85.0, 85.0)
    r = np.deg2rad(lat)
    return (1.0 - np.log(np.tan(r) + 1.0 / np.cos(r)) / np.pi) / 2.0


# --------------------------------------------------------------------------
# Downloader with on-disk cache
# --------------------------------------------------------------------------
class Downloader:
    def __init__(self, refresh: bool = False):
        self.refresh = refresh
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": USER_AGENT,
                "Accept": "image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5",
            }
        )
        self.network = 0
        self.cache_hits = 0
        self.hosts: dict[str, int] = {}

    # -- low level ---------------------------------------------------------
    def _fetch(
        self,
        sources: list[str],
        z: int = 0,
        x: int = 0,
        y: int = 0,
        headers: dict[str, str] | None = None,
    ) -> tuple[bytes, str]:
        last_error = "no sources"
        for attempt in range(3):
            for template in sources:
                url = template.format(z=z, x=x, y=y)
                try:
                    resp = self.session.get(url, timeout=TIMEOUT_S, headers=headers)
                    if resp.status_code == 200 and len(resp.content) > 100:
                        host = url.split("/")[2]
                        self.hosts[host] = self.hosts.get(host, 0) + 1
                        self.network += 1
                        time.sleep(REQUEST_DELAY_S)
                        return resp.content, url
                    last_error = f"HTTP {resp.status_code} from {url}"
                    if resp.status_code in (429, 503):
                        # Wikimedia and OSM occasionally rate-limit; back off.
                        retry_after = resp.headers.get("Retry-After")
                        try:
                            wait = float(retry_after) if retry_after else 5.0 * (attempt + 1)
                        except ValueError:
                            wait = 5.0 * (attempt + 1)
                        time.sleep(min(wait, 30.0))
                except requests.RequestException as exc:
                    last_error = f"{type(exc).__name__}: {exc} ({url})"
                time.sleep(REQUEST_DELAY_S)
            time.sleep(0.8 * (attempt + 1))
        raise RuntimeError(
            f"could not download tile z={z} x={x} y={y}: {last_error}"
        )

    # -- tile cache --------------------------------------------------------
    def get_tile(
        self, kind: str, z: int, x: int, y: int, sources: list[str]
    ) -> tuple[bytes, str]:
        path = CACHE_DIR / kind / f"{z}_{x}_{y}.png"
        if not self.refresh and path.exists():
            data = path.read_bytes()
            try:
                with Image.open(io.BytesIO(data)) as im:
                    im.load()
                    if im.size == (TILE_PX, TILE_PX):
                        self.cache_hits += 1
                        return data, "cache"
            except Exception:
                pass
            path.unlink(missing_ok=True)

        data, url = self._fetch(sources, z, x, y)
        try:
            with Image.open(io.BytesIO(data)) as im:
                im.load()
                if im.size != (TILE_PX, TILE_PX):
                    raise ValueError(f"unexpected tile size {im.size}")
        except Exception as exc:
            raise RuntimeError(f"invalid {kind} tile z={z} x={x} y={y}: {exc}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return data, url

    # -- plain URL cache ---------------------------------------------------
    def get_url(
        self,
        cache_name: str,
        urls: list[str] | str,
        headers: dict[str, str] | None = None,
    ) -> bytes:
        path = CACHE_DIR / "misc" / cache_name
        if not self.refresh and path.exists() and path.stat().st_size > 1000:
            self.cache_hits += 1
            return path.read_bytes()
        if isinstance(urls, str):
            urls = [urls]
        data, used = self._fetch(urls, headers=headers)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return data


# --------------------------------------------------------------------------
# DEM
# --------------------------------------------------------------------------
def build_dem(dl: Downloader, z: int) -> Path:
    print(f"\n[DEM] Terrarium tiles at z={z} ...")
    x0, x1, y0, y1 = tile_range(z)
    nx, ny = x1 - x0 + 1, y1 - y0 + 1
    print(f"[DEM] tiles x={x0}..{x1} y={y0}..{y1} ({nx * ny} tiles)")

    mosaic = np.empty((ny * TILE_PX, nx * TILE_PX), dtype=np.float32)
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            data, src = dl.get_tile("terrarium", z, tx, ty, TERRARIUM_SOURCES)
            with Image.open(io.BytesIO(data)) as im:
                rgb = np.asarray(im.convert("RGB"), dtype=np.float32)
            elev = rgb[..., 0] * 256.0 + rgb[..., 1] + rgb[..., 2] / 256.0 - 32768.0
            mosaic[
                (ty - y0) * TILE_PX : (ty - y0 + 1) * TILE_PX,
                (tx - x0) * TILE_PX : (tx - x0 + 1) * TILE_PX,
            ] = elev
        print(f"[DEM]   row {ty - y0 + 1}/{ny} done")

    print(
        f"[DEM] mosaic {mosaic.shape[1]}x{mosaic.shape[0]} px, "
        f"raw elevation min={mosaic.min():.1f} max={mosaic.max():.1f} m"
    )

    # Output grid: pixel centres span the frame edges, exactly like elevAt().
    lons = LON0 + np.arange(DEM_W, dtype=np.float64) / (DEM_W - 1) * (LON1 - LON0)
    lats = LAT1 - np.arange(DEM_H, dtype=np.float64) / (DEM_H - 1) * (LAT1 - LAT0)
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    dlon = (LON1 - LON0) / (DEM_W - 1)
    dlat = (LAT1 - LAT0) / (DEM_H - 1)

    # Area-average the high-resolution mosaic into each output cell.
    npx = (2 ** z) * TILE_PX
    gx = (lon_grid + 180.0) / 360.0 * npx - x0 * TILE_PX
    lat_top = np.clip(lat_grid + dlat / 2.0, -85.0, 85.0)
    lat_bot = np.clip(lat_grid - dlat / 2.0, -85.0, 85.0)
    gy_top = _mercator_y(lat_top) * npx - y0 * TILE_PX
    gy_bot = _mercator_y(lat_bot) * npx - y0 * TILE_PX
    wpx = dlon / 360.0 * npx

    hm, wm = mosaic.shape
    ix0 = np.clip(np.floor(gx - wpx / 2.0).astype(np.int64), 0, wm)
    ix1 = np.clip(np.ceil(gx + wpx / 2.0).astype(np.int64), 0, wm)
    iy0 = np.clip(np.floor(gy_top).astype(np.int64), 0, hm)
    iy1 = np.clip(np.ceil(gy_bot).astype(np.int64), 0, hm)
    ix1 = np.minimum(np.maximum(ix1, ix0 + 1), wm)
    iy1 = np.minimum(np.maximum(iy1, iy0 + 1), hm)
    ix0 = np.minimum(ix0, ix1 - 1)
    iy0 = np.minimum(iy0, iy1 - 1)

    # Summed-area table for fast exact box averages.
    integral = np.zeros((hm + 1, wm + 1), dtype=np.float64)
    integral[1:, 1:] = np.cumsum(
        np.cumsum(mosaic, axis=0, dtype=np.float64), axis=1
    )
    sums = (
        integral[iy1, ix1]
        - integral[iy0, ix1]
        - integral[iy1, ix0]
        + integral[iy0, ix0]
    )
    counts = (iy1 - iy0) * (ix1 - ix0)
    elev_avg = sums / np.maximum(counts, 1)

    levels = np.clip(
        np.rint(np.clip(elev_avg, 0.0, MAX_ELEV_M) / MAX_ELEV_M * 255.0),
        0,
        255,
    ).astype(np.uint8)

    out = ASSETS_DIR / "dem.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(levels, mode="L").save(out, optimize=True)

    decoded = levels.astype(np.float32) / 255.0 * MAX_ELEV_M
    print(
        f"[DEM] wrote {out} ({out.stat().st_size} bytes, {DEM_W}x{DEM_H}, L)\n"
        f"[DEM] decoded elevation min={decoded.min():.0f} "
        f"max={decoded.max():.0f} mean={decoded.mean():.0f} m"
    )
    for name, lon, lat in [
        ("Shenyang", 123.43, 41.80),
        ("Fushun", 123.96, 41.88),
        ("Hetu Ala", 124.83, 41.72),
        ("Sarhu", 124.10, 41.83),
        ("Changbai", 128.08, 42.00),
        ("Ningyuan", 120.72, 40.62),
    ]:
        val = _elev_at_levels(levels, lon, lat)
        print(f"[DEM]   spot {name:9s} ({lon:.2f}E,{lat:.2f}N) = {val:.0f} m")
    return out


def _elev_at_levels(levels: np.ndarray, lon: float, lat: float) -> float:
    """Exact port of elevAt() from act-1/index.html."""
    h, w = levels.shape
    fx = (lon - LON0) / (LON1 - LON0) * (w - 1)
    fy = (LAT1 - lat) / (LAT1 - LAT0) * (h - 1)
    fx = max(0.0, min(w - 1.001, fx))
    fy = max(0.0, min(h - 1.001, fy))
    x0, y0 = math.floor(fx), math.floor(fy)
    tx, ty = fx - x0, fy - y0

    def px(xx: int, yy: int) -> float:
        return float(levels[yy, xx]) / 255.0 * MAX_ELEV_M

    return (
        px(x0, y0) * (1 - tx) * (1 - ty)
        + px(x0 + 1, y0) * tx * (1 - ty)
        + px(x0, y0 + 1) * (1 - tx) * ty
        + px(x0 + 1, y0 + 1) * tx * ty
    )


# --------------------------------------------------------------------------
# High-resolution DEM + water mask (built only with --hi)
# --------------------------------------------------------------------------
def _build_terrarium_mosaic(
    dl: Downloader, z: int
) -> tuple[np.ndarray, int, int]:
    """Download and decode all Terrarium tiles covering the frame."""
    x0, x1, y0, y1 = tile_range(z)
    nx, ny = x1 - x0 + 1, y1 - y0 + 1
    print(f"[HI] Terrarium tiles at z={z}: x={x0}..{x1} y={y0}..{y1} ({nx * ny} tiles)")

    mosaic = np.empty((ny * TILE_PX, nx * TILE_PX), dtype=np.float32)
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            data, _ = dl.get_tile("terrarium", z, tx, ty, TERRARIUM_SOURCES)
            with Image.open(io.BytesIO(data)) as im:
                rgb = np.asarray(im.convert("RGB"), dtype=np.float32)
            elev = rgb[..., 0] * 256.0 + rgb[..., 1] + rgb[..., 2] / 256.0 - 32768.0
            mosaic[
                (ty - y0) * TILE_PX : (ty - y0 + 1) * TILE_PX,
                (tx - x0) * TILE_PX : (tx - x0 + 1) * TILE_PX,
            ] = elev
        print(f"[HI]   source row {ty - y0 + 1}/{ny} done")

    print(
        f"[HI] mosaic {mosaic.shape[1]}x{mosaic.shape[0]} px, "
        f"raw elevation min={mosaic.min():.1f} max={mosaic.max():.1f} m"
    )
    return mosaic, x0, y0


def _area_average_to_grid(
    mosaic: np.ndarray,
    z: int,
    tile_x0: int,
    tile_y0: int,
    out_w: int,
    out_h: int,
) -> np.ndarray:
    """Area-average source pixels into each output cell.

    Uses one output row at a time to avoid a multi-hundred-MB 2-D summed-area
    table at z=10. The result is the same box average as the base DEM path.
    """
    hm, wm = mosaic.shape
    lons = LON0 + np.arange(out_w, dtype=np.float64) / (out_w - 1) * (LON1 - LON0)
    lats = LAT1 - np.arange(out_h, dtype=np.float64) / (out_h - 1) * (LAT1 - LAT0)
    dlon = (LON1 - LON0) / (out_w - 1)
    dlat = (LAT1 - LAT0) / (out_h - 1)

    npx = (2 ** z) * TILE_PX
    gx = (lons + 180.0) / 360.0 * npx - tile_x0 * TILE_PX
    wpx = dlon / 360.0 * npx

    raw_ix0 = np.floor(gx - wpx / 2.0).astype(np.int64)
    raw_ix1 = np.ceil(gx + wpx / 2.0).astype(np.int64)
    raw_iy0 = np.floor(
        _mercator_y(lats + dlat / 2.0) * npx - tile_y0 * TILE_PX
    ).astype(np.int64)
    raw_iy1 = np.ceil(
        _mercator_y(lats - dlat / 2.0) * npx - tile_y0 * TILE_PX
    ).astype(np.int64)

    # Fail loudly rather than silently clamping at the frame edge.
    if (
        raw_ix0.min() < 0
        or raw_ix1.max() > wm
        or raw_iy0.min() < 0
        or raw_iy1.max() > hm
    ):
        raise RuntimeError(
            "hi-res sampling window leaves the tile mosaic; extend tile_range() "
            f"(x {raw_ix0.min()}..{raw_ix1.max()} of {wm}, "
            f"y {raw_iy0.min()}..{raw_iy1.max()} of {hm})"
        )

    ix0 = np.clip(raw_ix0, 0, wm)
    ix1 = np.clip(np.maximum(raw_ix1, raw_ix0 + 1), 0, wm)
    iy0 = np.clip(raw_iy0, 0, hm)
    iy1 = np.clip(np.maximum(raw_iy1, raw_iy0 + 1), 0, hm)
    ix0 = np.minimum(ix0, ix1 - 1)
    iy0 = np.minimum(iy0, iy1 - 1)

    out = np.empty((out_h, out_w), dtype=np.float32)
    cumsum = np.empty(wm + 1, dtype=np.float64)
    cumsum[0] = 0.0
    for i in range(out_h):
        ya, yb = int(iy0[i]), int(iy1[i])
        row_sum = mosaic[ya:yb].sum(axis=0, dtype=np.float64)
        np.cumsum(row_sum, out=cumsum[1:])
        out[i] = (cumsum[ix1] - cumsum[ix0]) / ((yb - ya) * (ix1 - ix0))
        if (i + 1) % 128 == 0 or i + 1 == out_h:
            print(f"[HI]   resampled row {i + 1}/{out_h}")
    return out


def _save_levels_png(levels: np.ndarray, path: Path) -> int:
    """Save 8-bit levels, falling back to a lossless 256-grey palette PNG."""
    Image.fromarray(levels, mode="L").save(path, optimize=True)
    size = path.stat().st_size
    if size > HI_DEM_BUDGET_BYTES:
        print(
            f"[HI] {path.name} is {size} bytes (> {HI_DEM_BUDGET_BYTES}); "
            "trying lossless 256-grey palette encoding"
        )
        tmp = path.with_name(path.stem + "_palette" + path.suffix)
        pimg = Image.frombytes("P", (levels.shape[1], levels.shape[0]), levels.tobytes())
        pimg.putpalette([v for i in range(256) for v in (i, i, i)])
        pimg.save(tmp, optimize=True)
        if tmp.stat().st_size < size:
            tmp.replace(path)
            size = path.stat().st_size
            print(f"[HI] palette PNG is smaller: {size} bytes")
        else:
            tmp.unlink(missing_ok=True)
            print("[HI] palette PNG did not help; keeping grayscale PNG")
    return size


def build_dem_hi(dl: Downloader, z: int) -> tuple[Path, Path]:
    """Build living-atlas/src/assets/dem-hi.png and water-mask.png.

    Elevation encoding is byte-for-byte the same mapping as dem.png:
    level = round(clamp(elev_m, 0, 2800) / 2800 * 255), decoded as
    level / 255 * 2800.
    """
    print(f"\n[HI] building {HI_W}x{HI_H} DEM + water mask ...")
    mosaic, tile_x0, tile_y0 = _build_terrarium_mosaic(dl, z)
    elev_avg = _area_average_to_grid(
        mosaic, z, tile_x0, tile_y0, HI_W, HI_H
    )

    levels = np.clip(
        np.rint(np.clip(elev_avg, 0.0, MAX_ELEV_M) / MAX_ELEV_M * 255.0),
        0,
        255,
    ).astype(np.uint8)

    dem_path = ASSETS_DIR / "dem-hi.png"
    dem_size = _save_levels_png(levels, dem_path)

    # Sea/open water: raw average elevation <= 0 m. 255 = water, 0 = land.
    water = (elev_avg <= 0.0).astype(np.uint8) * 255
    mask_path = ASSETS_DIR / "water-mask.png"
    Image.fromarray(water, mode="L").save(mask_path, optimize=True)

    decoded = levels.astype(np.float32) / 255.0 * MAX_ELEV_M
    water_frac = float((water == 255).mean())
    print(
        f"[HI] dem-hi.png {dem_size} bytes ({HI_W}x{HI_H}, L); "
        f"budget {HI_DEM_BUDGET_BYTES} bytes"
    )
    print(
        f"[HI] decoded elevation min={decoded.min():.0f} "
        f"max={decoded.max():.0f} mean={decoded.mean():.0f} m; "
        f"water={water_frac * 100:.1f}%"
    )
    print(
        f"[HI] water-mask.png {mask_path.stat().st_size} bytes "
        f"({HI_W}x{HI_H}, L; 255=water, 0=land)"
    )
    for name, lon, lat in [
        ("Shenyang", 123.43, 41.80),
        ("Fushun", 123.96, 41.88),
        ("Hetu Ala", 124.83, 41.72),
        ("Sarhu", 124.10, 41.83),
        ("Changbai", 128.08, 42.00),
        ("Ningyuan", 120.72, 40.62),
    ]:
        val = _elev_at_levels(levels, lon, lat)
        print(f"[HI]   spot {name:9s} ({lon:.2f}E,{lat:.2f}N) = {val:.0f} m")
    return dem_path, mask_path


# --------------------------------------------------------------------------
# Basemap
# --------------------------------------------------------------------------
def build_basemap(dl: Downloader, z: int) -> Path:
    print(f"\n[Basemap] OpenStreetMap tiles at z={z} ...")
    x0, x1, y0, y1 = tile_range(z)
    nx, ny = x1 - x0 + 1, y1 - y0 + 1
    print(f"[Basemap] tiles x={x0}..{x1} y={y0}..{y1} ({nx * ny} tiles)")

    mosaic = np.empty((ny * TILE_PX, nx * TILE_PX, 3), dtype=np.uint8)
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            data, src = dl.get_tile("osm", z, tx, ty, OSM_SOURCES)
            with Image.open(io.BytesIO(data)) as im:
                rgb = np.asarray(im.convert("RGB"), dtype=np.uint8)
            mosaic[
                (ty - y0) * TILE_PX : (ty - y0 + 1) * TILE_PX,
                (tx - x0) * TILE_PX : (tx - x0 + 1) * TILE_PX,
            ] = rgb
        print(f"[Basemap]   row {ty - y0 + 1}/{ny} done")

    # Reproject Web Mercator -> linear latitude at exactly 1600x1150.
    # Output pixel centres span the frame edges, matching the DEM.
    lons = LON0 + np.arange(BASEMAP_W, dtype=np.float64) / (BASEMAP_W - 1) * (
        LON1 - LON0
    )
    lats = LAT1 - np.arange(BASEMAP_H, dtype=np.float64) / (BASEMAP_H - 1) * (
        LAT1 - LAT0
    )
    lon_grid, lat_grid = np.meshgrid(lons, lats)

    npx = (2 ** z) * TILE_PX
    gx = (lon_grid + 180.0) / 360.0 * npx - x0 * TILE_PX
    gy = _mercator_y(lat_grid) * npx - y0 * TILE_PX

    hm, wm = mosaic.shape[:2]
    gx = np.clip(gx, 0.0, wm - 1.001)
    gy = np.clip(gy, 0.0, hm - 1.001)
    xa = np.floor(gx).astype(np.int64)
    ya = np.floor(gy).astype(np.int64)
    xb = np.minimum(xa + 1, wm - 1)
    yb = np.minimum(ya + 1, hm - 1)
    tx = (gx - xa)[..., None].astype(np.float32)
    ty = (gy - ya)[..., None].astype(np.float32)

    c00 = mosaic[ya, xa].astype(np.float32)
    c10 = mosaic[ya, xb].astype(np.float32)
    c01 = mosaic[yb, xa].astype(np.float32)
    c11 = mosaic[yb, xb].astype(np.float32)
    img = (
        c00 * (1 - tx) * (1 - ty)
        + c10 * tx * (1 - ty)
        + c01 * (1 - tx) * ty
        + c11 * tx * ty
    )
    rgb = np.clip(np.rint(img), 0, 255).astype(np.uint8)

    out = ASSETS_DIR / "basemap.jpg"
    Image.fromarray(rgb, mode="RGB").save(
        out, quality=88, optimize=True, progressive=True
    )
    print(
        f"[Basemap] wrote {out} ({out.stat().st_size} bytes, "
        f"{BASEMAP_W}x{BASEMAP_H}, RGB JPEG)"
    )
    print("[Basemap] attribution: (c) OpenStreetMap contributors, ODbL 1.0")
    return out


# --------------------------------------------------------------------------
# Portrait
# --------------------------------------------------------------------------
def build_portrait(dl: Downloader) -> Path:
    print("\n[Portrait] Wikimedia Commons public-domain portrait ...")
    data = dl.get_url(
        "nurhaci_1361x1869.jpg", PORTRAIT_URLS, headers=WIKIMEDIA_HEADERS
    )
    with Image.open(io.BytesIO(data)) as im:
        im.load()
        im = im.convert("RGB")
        width = 600
        height = round(im.height * width / im.width)
        im = im.resize((width, height), Image.Resampling.LANCZOS)

    out = ASSETS_DIR / "nurhaci.webp"
    im.save(out, "WEBP", quality=85, method=6)
    print(
        f"[Portrait] wrote {out} ({out.stat().st_size} bytes, "
        f"{width}x{height}, WebP q=85)"
    )
    print(f"[Portrait] source: {PORTRAIT_URL}")
    print(f"[Portrait] page:   {PORTRAIT_PAGE}")
    print(f"[Portrait] license: {PORTRAIT_LICENSE}")
    return out


# --------------------------------------------------------------------------
# Hillshade preview
# --------------------------------------------------------------------------
def _hillshade_rgb(levels: np.ndarray) -> np.ndarray:
    """Tinted shaded-relief rendering of an encoded elevation grid."""
    elev = levels.astype(np.float32) / 255.0 * MAX_ELEV_M
    h, w = levels.shape

    mean_lat = math.radians((LAT0 + LAT1) / 2.0)
    dx_m = (LON1 - LON0) / (w - 1) * 111320.0 * math.cos(mean_lat)
    dy_m = (LAT1 - LAT0) / (h - 1) * 110574.0

    gy, gx = np.gradient(elev, dy_m, dx_m)
    norm = np.sqrt(gx * gx + gy * gy + 1.0)
    nx, ny, nz = -gx / norm, -gy / norm, 1.0 / norm

    # Light from the north-west (x east, y south, z up).
    lx, ly, lz = -1.0, -1.0, 1.4
    lnorm = math.sqrt(lx * lx + ly * ly + lz * lz)
    shade = np.clip(nx * lx / lnorm + ny * ly / lnorm + nz * lz / lnorm, 0.0, 1.0)

    # Hypsometric tint. Water cells are drawn flat blue-grey.
    stops = np.array([0, 5, 80, 300, 800, 1500, 2200, 2800], dtype=np.float32)
    r = np.array([92, 112, 122, 158, 178, 166, 208, 246], dtype=np.float32)
    g = np.array([120, 146, 150, 168, 158, 132, 196, 246], dtype=np.float32)
    b = np.array([126, 144, 118, 112, 106, 94, 170, 246], dtype=np.float32)
    tint = np.stack(
        [np.interp(elev, stops, c) for c in (r, g, b)], axis=-1
    ).astype(np.float32)

    multiplier = 0.45 + 0.75 * shade
    rgb = tint * multiplier[..., None]
    water = elev < 5.0
    rgb[water] = np.array([78, 108, 118], dtype=np.float32)
    return np.clip(rgb, 0, 255).astype(np.uint8)


def _write_hillshade(
    dem_path: Path, out_path: Path, out_size: tuple[int, int], label: str
) -> Path:
    print(f"\n[{label}] rendering preview from {dem_path.name} ...")
    with Image.open(dem_path) as im:
        levels = np.asarray(im.convert("L"))
    preview = Image.fromarray(_hillshade_rgb(levels), mode="RGB")
    if preview.size != out_size:
        preview = preview.resize(out_size, Image.Resampling.LANCZOS)
    preview.save(out_path, optimize=True)
    print(
        f"[{label}] wrote {out_path} ({out_path.stat().st_size} bytes, "
        f"{out_size[0]}x{out_size[1]})"
    )
    return out_path


def build_hillshade(dem_path: Path) -> Path:
    out = _write_hillshade(
        dem_path, TOOLS_DIR / "preview_hillshade.png", (1024, 736), "Hillshade"
    )
    print(
        "[Hillshade] shows Liaodong Bay, the Liao plain, Liaodong peninsula, "
        "Yalu valley and the eastern ranges."
    )
    return out


def build_hillshade_hi(dem_path: Path) -> Path:
    out = _write_hillshade(
        dem_path,
        TOOLS_DIR / "preview_hillshade_hi.png",
        (HI_W, HI_H),
        "Hillshade HI",
    )
    print(
        "[Hillshade HI] smooth coastline check: Liaodong Bay, Liaodong "
        "peninsula, Yalu estuary and Changbai crest."
    )
    return out


# --------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--refresh", action="store_true", help="ignore tools/.cache and redownload"
    )
    parser.add_argument(
        "--dem-zoom", type=int, default=DEM_ZOOM, help="Terrarium zoom (default 8)"
    )
    parser.add_argument(
        "--basemap-zoom",
        type=int,
        default=BASEMAP_ZOOM,
        help="OSM raster zoom (default 8)",
    )
    parser.add_argument(
        "--hi",
        action="store_true",
        help=(
            "build only the high-resolution dem-hi.png, water-mask.png and "
            "preview_hillshade_hi.png; leaves the 256 px assets untouched"
        ),
    )
    parser.add_argument(
        "--hi-zoom",
        type=int,
        default=HI_ZOOM,
        help="Terrarium zoom for --hi (default 10)",
    )
    args = parser.parse_args()

    for name, z in (("dem", args.dem_zoom), ("basemap", args.basemap_zoom)):
        if not 5 <= z <= 10:
            parser.error(f"--{name}-zoom must be between 5 and 10")
    if not 9 <= args.hi_zoom <= 11:
        parser.error("--hi-zoom must be between 9 and 11")

    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    if args.hi:
        print("storytelling-map / living-atlas HIGH-RES asset builder (--hi)")
        print(
            f"frame: lon {LON0}..{LON1} E, lat {LAT0}..{LAT1} N | "
            f"dem-hi + water-mask {HI_W}x{HI_H} | Terrarium z={args.hi_zoom}"
        )
        dl = Downloader(refresh=args.refresh)
        dem_hi_path, mask_path = build_dem_hi(dl, args.hi_zoom)
        preview_hi_path = build_hillshade_hi(dem_hi_path)
        print("\nSummary")
        for p in (dem_hi_path, mask_path, preview_hi_path):
            print(f"  {p.relative_to(REPO_ROOT)}  {p.stat().st_size} bytes")
        print(
            f"  network requests: {dl.network}, cache hits: {dl.cache_hits}, "
            f"hosts: {dl.hosts}"
        )
        if dem_hi_path.stat().st_size > HI_DEM_BUDGET_BYTES:
            print(
                f"  WARNING: dem-hi.png exceeds {HI_DEM_BUDGET_BYTES} bytes; "
                "consider the lossless palette fallback or a coarser grid."
            )
        else:
            print(
                f"  dem-hi.png is under the {HI_DEM_BUDGET_BYTES}-byte "
                "base64-inlining budget."
            )
        print("\nNow run: python tools/verify_assets.py")
        return 0

    print("storytelling-map / living-atlas asset builder")
    print(
        f"frame: lon {LON0}..{LON1} E, lat {LAT0}..{LAT1} N | "
        f"DEM {DEM_W}x{DEM_H} | basemap {BASEMAP_W}x{BASEMAP_H}"
    )

    dl = Downloader(refresh=args.refresh)
    dem_path = build_dem(dl, args.dem_zoom)
    basemap_path = build_basemap(dl, args.basemap_zoom)
    portrait_path = build_portrait(dl)
    preview_path = build_hillshade(dem_path)

    print("\nSummary")
    for p in (dem_path, basemap_path, portrait_path, preview_path):
        print(f"  {p.relative_to(REPO_ROOT)}  {p.stat().st_size} bytes")
    print(
        f"  network requests: {dl.network}, cache hits: {dl.cache_hits}, "
        f"hosts: {dl.hosts}"
    )
    print("\nNow run: python tools/verify_assets.py")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # keep the traceback context for debugging
        print(f"\nERROR: {exc}", file=sys.stderr)
        raise
