#!/usr/bin/env python3
"""Build lossless RGBA PNG vector fields (`atlas-vector-field-v1`) for WebGL rendering.

Sources (all fetched over verified HTTPS; TLS verification is never disabled):
  1. NOAA NCEP GFS 0.25° 10 m wind (land + ocean, primary via UCAR THREDDS NCSS)
     Fallback: NOAA NCEP Global 0.5° 10 m wind via PacIOOS ERDDAP (`ncep_global`).
  2. NOAA CoastWatch Metop-C ASCAT 10 m wind (0.33° native, ocean-only, 3-day composite).
  3. NOAA CoastWatch Near Real Time Geostrophic Currents (`miamicurrents`, 0.20° native,
     ~64.7°S–64.7°N).

Notes on evaluated regional current sources (verified 2026-12-25):
  * `tds.hycom.org` failed TLS verification with an expired certificate during build
    (`CERTIFICATE_VERIFY_FAILED: certificate has expired`) and is not used.
  * PacIOOS `roms_wpac_assim` is live (0.07°, depth=0.25 m), but covers only
    `[116.1°E–148.9°E, 1.95°N–26.94°N]`, omitting the Bohai/Yellow/East China Sea north
    of 26.9°N and the western South China Sea west of 116.1°E. To preserve seamless full
    coverage of `[98, 2, 142, 46]`, `currents-china-seas.png` uses native 0.20°
    `miamicurrents`.

Raw NetCDF downloads stay in gitignored `atlas-data/.cache/ocean-weather/`.
Generated PNGs and `manifest.json` are written atomically to
`atlas-data/datasets/global-layers/vector-fields/`.

Usage:
    python atlas-data/scripts/build_vector_fields.py
"""
from __future__ import annotations

import datetime as dt
import json
import re
import shutil
import ssl
import sys
import time
import urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any

import numpy as np
from PIL import Image
from scipy.io import netcdf_file

REPO_ROOT = Path(__file__).resolve().parents[2]
CACHE_DIR = REPO_ROOT / "atlas-data" / ".cache" / "ocean-weather"
OUT_DIR = REPO_ROOT / "atlas-data" / "datasets" / "global-layers" / "vector-fields"
MANIFEST_PATH = OUT_DIR / "manifest.json"

GFS_NCSS_BASE = "https://thredds.ucar.edu/thredds/ncss/grid/grib/NCEP/GFS/Global_0p25deg/Best"
GFS_NCSS_QUERY = (
    "var=u-component_of_wind_height_above_ground"
    "&var=v-component_of_wind_height_above_ground"
    "&vertCoord=10"
    "&north=80&south=-80&west=-180&east=180"
    "&time_start=present&time_duration=PT0H"
    "&accept=netcdf"
)

NCEP_FALLBACK_BASE = "https://pae-paha.pacioos.hawaii.edu/erddap/griddap/ncep_global.nc"
NCEP_FALLBACK_QUERY = (
    "ugrd10m[(last)][(-80):1:(80)][(0):1:(359.5)],"
    "vgrd10m[(last)][(-80):1:(80)][(0):1:(359.5)]"
)

ASCAT_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdQCwindproducts3day.nc"
ASCAT_QUERY = (
    "wind_u[(last)][(10.0)][(-80):1:(80)][(-179.9):1:(179.9)],"
    "wind_v[(last)][(10.0)][(-80):1:(80)][(-179.9):1:(179.9)]"
)

MIAMI_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/miamicurrents.nc"
MIAMI_QUERY = (
    "u_current[(last)][(-64.7):1:(64.7)][(-179.9):1:(179.9)],"
    "v_current[(last)][(-64.7):1:(64.7)][(-179.9):1:(179.9)]"
)

WIND_BOUNDS = (-30.0, 30.0, -30.0, 30.0)  # uMin, uMax, vMin, vMax (m/s)
CURRENT_BOUNDS = (-2.0, 2.0, -2.0, 2.0)  # uMin, uMax, vMin, vMax (m/s)

REGIONAL_SPECS = [
    {
        "id": "china-seas",
        "zh": "中国近海",
        "en": "China Seas",
        "bounds": [98.0, 2.0, 142.0, 46.0],
        "minZoom": 3.2,
    },
    {
        "id": "north-sea",
        "zh": "北海",
        "en": "North Sea",
        "bounds": [-16.0, 44.0, 28.0, 70.0],
        "minZoom": 3.2,
    },
    {
        "id": "persian-gulf",
        "zh": "波斯湾",
        "en": "Persian Gulf",
        "bounds": [36.0, 8.0, 72.0, 34.0],
        "minZoom": 3.2,
    },
]

MANIFEST_NOTES = [
    "Format atlas-vector-field-v1: lossless RGBA PNG, row 0 = north, col 0 = west (lon in [-180, 180]). R=u, G=v linearly mapped to [min,max], B=255 valid / 0 masked (R=G=128 on masked cells), A=255.",
    "tds.hycom.org returned SSL CERTIFICATE_VERIFY_FAILED (certificate has expired) during pipeline build; TLS verification is never disabled, so HYCOM is excluded.",
    "PacIOOS roms_wpac_assim (0.07°, depth=0.25 m) is live but only spans [116.1, 1.95, 148.9, 26.94], missing Bohai/Yellow/East China Sea and western South China Sea; currents-china-seas.png uses native 0.20° miamicurrents for seamless full coverage of [98, 2, 142, 46].",
]

CF_TIME_RE = re.compile(
    r"^\s*(seconds?|minutes?|hours?|days?)\s+since\s+"
    r"(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{2}:\d{2}:\d{2})(?:\.\d+)?)?\s*(?:Z|UTC)?\s*$",
    re.IGNORECASE,
)

UNIT_TO_SECONDS = {
    "second": 1.0,
    "seconds": 1.0,
    "minute": 60.0,
    "minutes": 60.0,
    "hour": 3600.0,
    "hours": 3600.0,
    "day": 86400.0,
    "days": 86400.0,
}


def _ssl_context() -> ssl.SSLContext:
    return ssl.create_default_context()


def fetch_netcdf(
    base: str,
    query: str,
    target: Path,
    *,
    attempts: int = 3,
    base_delay: float = 2.0,
    timeout: int = 180,
) -> Path:
    """Download a NetCDF-3 classic slice atomically with exponential backoff."""
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"{base}?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": "storytelling-map-atlas/1"})
    ctx = _ssl_context()
    last_err: Exception | None = None
    for attempt in range(attempts):
        with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as fh:
            tmp = Path(fh.name)
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp, tmp.open("wb") as out:
                shutil.copyfileobj(resp, out)
            size = tmp.stat().st_size
            with tmp.open("rb") as check:
                magic = check.read(4)
            if not magic.startswith(b"CDF"):
                with tmp.open("rb") as check:
                    preview = check.read(240).decode("utf-8", "replace").strip()
                raise ValueError(f"Expected NetCDF-3 magic CDF, got {magic!r}: {preview[:160]}")
            tmp.replace(target)
            label = target.relative_to(REPO_ROOT) if target.is_relative_to(REPO_ROOT) else target
            print(f"[fetch] {label} ({size / 1024:.1f} KB)")
            return target
        except Exception as exc:
            last_err = exc
            if attempt + 1 >= attempts:
                break
            delay = base_delay * (2 ** attempt)
            print(f"[retry {attempt + 1}/{attempts}] {target.name}: {exc} (sleep {delay:.1f}s)", file=sys.stderr)
            time.sleep(delay)
        finally:
            tmp.unlink(missing_ok=True)
    assert last_err is not None
    raise last_err


def _decode_attr_str(val: Any) -> str:
    if isinstance(val, bytes):
        return val.decode("utf-8", "replace")
    return str(val)


def _find_var_name(nc, candidates: tuple[str, ...]) -> str:
    for name in candidates:
        if name in nc.variables:
            return name
    raise KeyError(f"None of variables {candidates} found in {sorted(nc.variables.keys())}")


def _read_cf_var(nc, name: str) -> np.ndarray:
    """Read a NetCDF variable applying CF _FillValue, missing_value, scale_factor, add_offset."""
    var = nc.variables[name]
    attrs = getattr(var, "_attributes", {}) or {}
    arr = np.array(var.data, dtype=np.float64, copy=True).squeeze()
    if arr.ndim != 2:
        raise ValueError(f"Variable {name} expected 2D after squeeze, got shape {arr.shape}")
    invalid = ~np.isfinite(arr)
    for key in ("_FillValue", "missing_value"):
        if key not in attrs:
            continue
        raw_vals = np.asarray(attrs[key], dtype=np.float64).reshape(-1)
        for fill in raw_vals:
            if np.isnan(fill):
                invalid |= np.isnan(arr)
            else:
                invalid |= np.isclose(arr, fill, rtol=1e-6, atol=1e-6)
    arr[invalid] = np.nan
    scale = attrs.get("scale_factor")
    offset = attrs.get("add_offset")
    if scale is not None:
        arr = arr * float(np.asarray(scale, dtype=np.float64).reshape(-1)[0])
    if offset is not None:
        arr = arr + float(np.asarray(offset, dtype=np.float64).reshape(-1)[0])
    arr[(arr < -900.0) | (arr > 900.0) | ~np.isfinite(arr)] = np.nan
    return arr


def _decode_cf_time(nc) -> str:
    for name in ("time", "time1", "time2", "time3", "reftime"):
        if name not in nc.variables:
            continue
        var = nc.variables[name]
        vals = np.asarray(var.data, dtype=np.float64).reshape(-1)
        vals = vals[np.isfinite(vals)]
        if vals.size == 0:
            continue
        value = float(vals[-1])
        attrs = getattr(var, "_attributes", {}) or {}
        units = _decode_attr_str(attrs.get("units", "seconds since 1970-01-01T00:00:00Z"))
        match = CF_TIME_RE.match(units)
        if not match:
            raise ValueError(f"Unsupported CF time units for {name}: {units!r}")
        unit_name, date_part, time_part = match.groups()
        time_part = time_part or "00:00:00"
        origin = dt.datetime.fromisoformat(f"{date_part}T{time_part}").replace(tzinfo=dt.timezone.utc)
        stamp = origin + dt.timedelta(seconds=value * UNIT_TO_SECONDS[unit_name.lower()])
        return stamp.strftime("%Y-%m-%dT%H:%M:%SZ")
    raise KeyError(f"No recognized time coordinate in {sorted(nc.variables.keys())}")


def _normalize_grid(
    lat: np.ndarray, lon: np.ndarray, u: np.ndarray, v: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Ensure row 0 = north (lat descending), col 0 = west (lon ascending in [-180, 180))."""
    lat = np.array(lat, dtype=np.float64, copy=True).reshape(-1)
    lon = np.array(lon, dtype=np.float64, copy=True).reshape(-1)
    if u.shape != (lat.size, lon.size) or v.shape != (lat.size, lon.size):
        raise ValueError(f"Shape mismatch: lat={lat.shape}, lon={lon.shape}, u={u.shape}, v={v.shape}")

    # Wrap longitudes into [-180, 180) and sort strictly ascending (drop duplicate meridian if any).
    lon_wrapped = ((lon + 180.0) % 360.0) - 180.0
    order = np.argsort(lon_wrapped, kind="mergesort")
    lon_sorted = lon_wrapped[order]
    u = u[:, order]
    v = v[:, order]
    _, uniq_idx = np.unique(np.round(lon_sorted, 6), return_index=True)
    if uniq_idx.size != lon_sorted.size:
        lon_sorted = lon_sorted[uniq_idx]
        u = u[:, uniq_idx]
        v = v[:, uniq_idx]

    # Ensure latitudes strictly descending (row 0 = north).
    if lat[0] < lat[-1]:
        lat = lat[::-1]
        u = u[::-1, :]
        v = v[::-1, :]
    elif not np.all(np.diff(lat) < 0):
        lat_order = np.argsort(lat)[::-1]
        lat = lat[lat_order]
        u = u[lat_order, :]
        v = v[lat_order, :]

    if not (lat[0] > lat[-1] and lon_sorted[0] < lon_sorted[-1]):
        raise ValueError("Grid normalization failed orientation invariants")
    return lat, lon_sorted, u, v


def _load_grid(
    path: Path, u_names: tuple[str, ...], v_names: tuple[str, ...]
) -> tuple[str, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    with netcdf_file(str(path), "r", mmap=False) as nc:
        source_time = _decode_cf_time(nc)
        lat_name = _find_var_name(nc, ("latitude", "lat"))
        lon_name = _find_var_name(nc, ("longitude", "lon"))
        u_name = _find_var_name(nc, u_names)
        v_name = _find_var_name(nc, v_names)
        lat = nc.variables[lat_name].data
        lon = nc.variables[lon_name].data
        u = _read_cf_var(nc, u_name)
        v = _read_cf_var(nc, v_name)
    lat, lon, u, v = _normalize_grid(lat, lon, u, v)
    return source_time, lat, lon, u, v


def _resolution(lat: np.ndarray, lon: np.ndarray) -> tuple[float, float]:
    dy = float(np.median(np.abs(np.diff(lat))))
    dx = float(np.median(np.abs(np.diff(lon))))
    return dx, dy


def _grid_bounds(lat: np.ndarray, lon: np.ndarray, *, snap_global_lon: bool = False) -> list[float]:
    dx, dy = _resolution(lat, lon)
    west = max(-180.0, float(lon[0]) - dx / 2.0)
    east = min(180.0, float(lon[-1]) + dx / 2.0)
    south = max(-90.0, float(lat[-1]) - dy / 2.0)
    north = min(90.0, float(lat[0]) + dy / 2.0)
    if snap_global_lon and (float(lon[-1]) - float(lon[0]) + dx) >= 358.0:
        west, east = -180.0, 180.0
    return [round(west, 4), round(south, 4), round(east, 4), round(north, 4)]


def _crop_grid(
    lat: np.ndarray, lon: np.ndarray, u: np.ndarray, v: np.ndarray, bounds: list[float]
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    west, south, east, north = bounds
    eps = 1e-6
    lat_mask = (lat >= south - eps) & (lat <= north + eps)
    lon_mask = (lon >= west - eps) & (lon <= east + eps)
    if not np.any(lat_mask) or not np.any(lon_mask):
        raise ValueError(f"Empty crop for bounds {bounds}")
    return lat[lat_mask], lon[lon_mask], u[np.ix_(lat_mask, lon_mask)], v[np.ix_(lat_mask, lon_mask)]


def _block_average(
    lat: np.ndarray, lon: np.ndarray, u: np.ndarray, v: np.ndarray, factor: int = 2
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """NaN-aware k×k block average preserving row 0 = north and col 0 = west."""
    if factor <= 1:
        return lat, lon, u, v
    h = (lat.size // factor) * factor
    w = (lon.size // factor) * factor
    if h < factor or w < factor:
        raise ValueError(f"Grid too small ({lat.size}x{lon.size}) for factor {factor}")
    lat_b = lat[:h].reshape(h // factor, factor).mean(axis=1)
    lon_b = lon[:w].reshape(w // factor, factor).mean(axis=1)
    u_crop = u[:h, :w]
    v_crop = v[:h, :w]
    valid = np.isfinite(u_crop) & np.isfinite(v_crop)
    u0 = np.where(valid, u_crop, 0.0).reshape(h // factor, factor, w // factor, factor)
    v0 = np.where(valid, v_crop, 0.0).reshape(h // factor, factor, w // factor, factor)
    cnt = valid.reshape(h // factor, factor, w // factor, factor).sum(axis=(1, 3))
    with np.errstate(invalid="ignore", divide="ignore"):
        u_avg = np.where(cnt > 0, u0.sum(axis=(1, 3)) / cnt, np.nan)
        v_avg = np.where(cnt > 0, v0.sum(axis=(1, 3)) / cnt, np.nan)
    return lat_b, lon_b, u_avg, v_avg


def _encode_rgba(
    u: np.ndarray,
    v: np.ndarray,
    bounds_uv: tuple[float, float, float, float],
) -> tuple[np.ndarray, dict[str, Any]]:
    u_min, u_max, v_min, v_max = bounds_uv
    valid = np.isfinite(u) & np.isfinite(v)
    r = np.full(u.shape, 128, dtype=np.uint8)
    g = np.full(v.shape, 128, dtype=np.uint8)
    b = np.zeros(u.shape, dtype=np.uint8)
    a = np.full(u.shape, 255, dtype=np.uint8)
    if np.any(valid):
        u_norm = np.clip((u[valid] - u_min) / (u_max - u_min), 0.0, 1.0)
        v_norm = np.clip((v[valid] - v_min) / (v_max - v_min), 0.0, 1.0)
        r[valid] = np.rint(u_norm * 255.0).astype(np.uint8)
        g[valid] = np.rint(v_norm * 255.0).astype(np.uint8)
        b[valid] = 255
        spd = np.hypot(u[valid], v[valid])
        stats = {
            "validPct": round(float(valid.mean() * 100.0), 1),
            "minSpeed": round(float(spd.min()), 3),
            "maxSpeed": round(float(spd.max()), 3),
            "p95Speed": round(float(np.percentile(spd, 95)), 3),
            "uClipped": int(np.sum((u[valid] < u_min) | (u[valid] > u_max))),
            "vClipped": int(np.sum((v[valid] < v_min) | (v[valid] > v_max))),
        }
    else:
        stats = {
            "validPct": 0.0,
            "minSpeed": 0.0,
            "maxSpeed": 0.0,
            "p95Speed": 0.0,
            "uClipped": 0,
            "vClipped": 0,
        }
    rgba = np.stack([r, g, b, a], axis=-1)
    return rgba, stats


def _write_png_atomic(target: Path, rgba: np.ndarray) -> int:
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as fh:
        tmp = Path(fh.name)
    try:
        Image.fromarray(rgba, mode="RGBA").save(tmp, format="PNG", optimize=True)
        size = tmp.stat().st_size
        tmp.replace(target)
        return size
    finally:
        tmp.unlink(missing_ok=True)


def _write_json_atomic(target: Path, payload: dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False, mode="w", encoding="utf-8") as fh:
        tmp = Path(fh.name)
        json.dump(payload, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    try:
        tmp.replace(target)
    finally:
        tmp.unlink(missing_ok=True)


def _sample_mask(rgba: np.ndarray, bounds: list[float], target_lat: float, target_lon: float) -> int:
    w, s, e, n = bounds
    h, width, _ = rgba.shape
    row = int(np.clip(round((n - target_lat) / (n - s) * (h - 1)), 0, h - 1))
    col = int(np.clip(round((target_lon - w) / (e - w) * (width - 1)), 0, width - 1))
    return int(rgba[row, col, 2])


def _emit_layer_png(
    filename: str,
    lat: np.ndarray,
    lon: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    *,
    bounds_uv: tuple[float, float, float, float],
    source_time: str,
    units: str,
    attribution: str,
    snap_global_lon: bool = False,
    bounds_override: list[float] | None = None,
) -> dict[str, Any]:
    if not (lat[0] > lat[-1] and lon[0] < lon[-1]):
        raise ValueError(f"{filename}: orientation invariant violated")
    dx, dy = _resolution(lat, lon)
    res_deg = round((dx + dy) / 2.0, 2)
    bounds = bounds_override if bounds_override is not None else _grid_bounds(lat, lon, snap_global_lon=snap_global_lon)
    rgba, stats = _encode_rgba(u, v, bounds_uv)
    size = _write_png_atomic(OUT_DIR / filename, rgba)
    h, w, _ = rgba.shape
    extra = ""
    if snap_global_lon:
        sahara = _sample_mask(rgba, bounds, 23.0, 12.0)
        asia = _sample_mask(rgba, bounds, 42.0, 65.0)
        pacific = _sample_mask(rgba, bounds, 20.0, -150.0)
        extra = f" | mask(Sahara={sahara}, CAsia={asia}, Pacific={pacific})"
    print(
        f"[png] {filename}: {w}x{h}, {size / 1024:.1f} KB, res={res_deg}°, "
        f"bounds={bounds}, valid={stats['validPct']}%, "
        f"spd={stats['minSpeed']}..{stats['maxSpeed']} (p95={stats['p95Speed']}) {units}, "
        f"north={lat[0]:.2f}..{lat[-1]:.2f}, west={lon[0]:.2f}..{lon[-1]:.2f}, "
        f"time={source_time}{extra}"
    )
    u_min, u_max, v_min, v_max = bounds_uv
    return {
        "file": filename,
        "bounds": bounds,
        "width": int(w),
        "height": int(h),
        "uMin": u_min,
        "uMax": u_max,
        "vMin": v_min,
        "vMax": v_max,
        "resolutionDeg": res_deg,
        "sourceTime": source_time,
        "units": units,
        "attribution": attribution,
    }


def _load_prior_manifest() -> dict[str, Any]:
    if not MANIFEST_PATH.exists():
        return {}
    try:
        data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _safe_prior_asset_exists(raw_file: Any) -> bool:
    if not isinstance(raw_file, str) or not raw_file.strip():
        return False
    out_root = OUT_DIR.resolve()
    candidate = (out_root / raw_file).resolve()
    if candidate == out_root or not candidate.is_relative_to(out_root):
        return False
    return candidate.is_file()


def _prior_field_usable(prior_fields: dict[str, Any], key: str) -> dict[str, Any] | None:
    entry = prior_fields.get(key)
    if not isinstance(entry, dict) or not isinstance(entry.get("global"), dict):
        return None
    if not _safe_prior_asset_exists(entry["global"].get("file")):
        return None
    for reg in entry.get("regions", []):
        if not isinstance(reg, dict) or not _safe_prior_asset_exists(reg.get("file")):
            return None
    return entry


def build_wind_gfs() -> dict[str, Any]:
    attribution = "NOAA NCEP GFS (via UCAR THREDDS)"
    downsample_factor = 2
    try:
        path = fetch_netcdf(GFS_NCSS_BASE, GFS_NCSS_QUERY, CACHE_DIR / "gfs_0p25_wind_latest.nc")
        source_time, lat, lon, u, v = _load_grid(
            path,
            ("u-component_of_wind_height_above_ground", "ugrd10m", "u"),
            ("v-component_of_wind_height_above_ground", "vgrd10m", "v"),
        )
        res_label = "0.25°"
    except Exception as exc:
        print(f"[warn] UCAR GFS 0.25° failed ({exc}); falling back to PacIOOS ncep_global 0.5°", file=sys.stderr)
        path = fetch_netcdf(NCEP_FALLBACK_BASE, NCEP_FALLBACK_QUERY, CACHE_DIR / "ncep_global_0p5_wind_latest.nc")
        source_time, lat, lon, u, v = _load_grid(
            path,
            ("ugrd10m", "u"),
            ("vgrd10m", "v"),
        )
        attribution = "NOAA NCEP GFS 0.5° (via PacIOOS ERDDAP)"
        downsample_factor = 1
        res_label = "0.5°"

    gl_lat, gl_lon, gl_u, gl_v = _block_average(lat, lon, u, v, factor=downsample_factor)
    global_meta = _emit_layer_png(
        "wind-gfs-global.png",
        gl_lat,
        gl_lon,
        gl_u,
        gl_v,
        bounds_uv=WIND_BOUNDS,
        source_time=source_time,
        units="m/s",
        attribution=attribution,
        snap_global_lon=True,
    )

    regions: list[dict[str, Any]] = []
    for reg in REGIONAL_SPECS:
        r_lat, r_lon, r_u, r_v = _crop_grid(lat, lon, u, v, reg["bounds"])
        meta = _emit_layer_png(
            f"wind-gfs-{reg['id']}.png",
            r_lat,
            r_lon,
            r_u,
            r_v,
            bounds_uv=WIND_BOUNDS,
            source_time=source_time,
            units="m/s",
            attribution=attribution,
        )
        regions.append(
            {
                "id": reg["id"],
                "label": {"zh": f"{reg['zh']} {res_label}", "en": f"{reg['en']} {res_label}"},
                "minZoom": reg["minZoom"],
                **meta,
            }
        )

    return {
        "kind": "wind",
        "sourceId": "gfs",
        "label": {"zh": f"GFS {res_label}", "en": f"GFS {res_label}"},
        "global": global_meta,
        "regions": regions,
    }


def build_wind_ascat() -> dict[str, Any]:
    path = fetch_netcdf(ASCAT_BASE, ASCAT_QUERY, CACHE_DIR / "ascat_wind_3day_full_latest.nc")
    source_time, lat, lon, u, v = _load_grid(path, ("wind_u", "u"), ("wind_v", "v"))
    attribution = "NOAA CoastWatch Metop-C ASCAT (3-day composite, ocean only)"
    global_meta = _emit_layer_png(
        "wind-ascat-global.png",
        lat,
        lon,
        u,
        v,
        bounds_uv=WIND_BOUNDS,
        source_time=source_time,
        units="m/s",
        attribution=attribution,
        snap_global_lon=True,
    )
    return {
        "kind": "wind",
        "sourceId": "ascat",
        "label": {"zh": "ASCAT 卫星", "en": "ASCAT Sat"},
        "global": global_meta,
        "regions": [],
    }


def build_currents() -> dict[str, Any]:
    path = fetch_netcdf(MIAMI_BASE, MIAMI_QUERY, CACHE_DIR / "miami_currents_full_latest.nc")
    source_time, lat, lon, u, v = _load_grid(path, ("u_current", "u"), ("v_current", "v"))
    attribution = "NOAA CoastWatch / AOML Geostrophic Surface Currents (miamicurrents)"

    gl_lat, gl_lon, gl_u, gl_v = _block_average(lat, lon, u, v, factor=2)
    global_meta = _emit_layer_png(
        "currents-global.png",
        gl_lat,
        gl_lon,
        gl_u,
        gl_v,
        bounds_uv=CURRENT_BOUNDS,
        source_time=source_time,
        units="m/s",
        attribution=attribution,
        snap_global_lon=True,
    )

    regions: list[dict[str, Any]] = []
    for reg in REGIONAL_SPECS:
        r_lat, r_lon, r_u, r_v = _crop_grid(lat, lon, u, v, reg["bounds"])
        meta = _emit_layer_png(
            f"currents-{reg['id']}.png",
            r_lat,
            r_lon,
            r_u,
            r_v,
            bounds_uv=CURRENT_BOUNDS,
            source_time=source_time,
            units="m/s",
            attribution=attribution,
        )
        regions.append(
            {
                "id": reg["id"],
                "label": {"zh": f"{reg['zh']} 0.20°", "en": f"{reg['en']} 0.20°"},
                "minZoom": reg["minZoom"],
                **meta,
            }
        )

    return {
        "kind": "currents",
        "sourceId": "miamicurrents",
        "label": {"zh": "表层洋流", "en": "Currents"},
        "global": global_meta,
        "regions": regions,
    }


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    prior_manifest = _load_prior_manifest()
    prior_fields = prior_manifest.get("fields", {})
    if not isinstance(prior_fields, dict):
        prior_fields = {}

    fields: dict[str, Any] = {}
    fresh_ok = 0
    errors: list[str] = []

    builders = [
        ("wind-gfs", build_wind_gfs, True),
        ("wind-ascat", build_wind_ascat, False),
        ("currents", build_currents, True),
    ]
    for key, fn, required in builders:
        try:
            fields[key] = fn()
            fresh_ok += 1
        except Exception as exc:
            msg = f"{key}: {exc}"
            errors.append(msg)
            print(f"[error] {msg}", file=sys.stderr)
            fallback = _prior_field_usable(prior_fields, key)
            if fallback is not None:
                print(f"[warn] retaining previous valid {key} files from manifest.json", file=sys.stderr)
                fields[key] = fallback
            elif required:
                print(f"[error] no prior fallback available for required field {key}", file=sys.stderr)

    if fresh_ok == 0:
        print("[fatal] all vector-field sources failed", file=sys.stderr)
        return 1
    for required_key in ("wind-gfs", "currents"):
        if required_key not in fields:
            print(f"[fatal] required field missing with no prior fallback: {required_key}", file=sys.stderr)
            return 1

    # Avoid empty manifest churn when upstream slices/metadata are unchanged.
    if fields == prior_fields and prior_manifest.get("format") == "atlas-vector-field-v1":
        print(f"[manifest] unchanged ({len(fields)} fields, {fresh_ok} refreshed, {len(errors)} error(s)) — skipping timestamp rewrite")
        return 0

    manifest = {
        "format": "atlas-vector-field-v1",
        "generatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "notes": MANIFEST_NOTES,
        "fields": fields,
    }
    _write_json_atomic(MANIFEST_PATH, manifest)
    print(f"[manifest] {MANIFEST_PATH.relative_to(REPO_ROOT)} ({len(fields)} fields, {fresh_ok} refreshed, {len(errors)} error(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
