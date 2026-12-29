#!/usr/bin/env python3
"""Refresh the near-real-time offshore wind and ocean-current streamlines.

Sources (public NOAA CoastWatch ERDDAP, free use/redistribution):
  * Metop-C ASCAT merged ocean surface winds (10 m, 3-day composite)
    https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdQCwindproducts3day
  * Near Real Time Geostrophic Currents (altimetry + MDT, global)
    https://coastwatch.pfeg.noaa.gov/erddap/griddap/miamicurrents

This script intentionally downloads the latest (``[(last)]``) slices directly
instead of using the historical ``sources.lock.json`` snapshot mechanism, since
the time axis changes. Raw NetCDF inputs stay in gitignored
``atlas-data/.cache/ocean-weather/``. Re-run to refresh the two committed
GeoJSON streamlines and refresh the data audit afterwards:

    python atlas-data/scripts/refresh_ocean_weather.py
    node atlas-data/scripts/build_map_atlas_catalog.mjs
"""
from __future__ import annotations

import argparse
import datetime as dt
import shutil
import sys
import time
import urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
from scipy.io import netcdf_file

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib.geojson import write_geojson
from lib.registry import entry_builders, update_registry
from lib.streamlines import build_streamlines

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "atlas-data" / "datasets" / "global-layers"
CACHE_DIR = REPO_ROOT / "atlas-data" / ".cache" / "ocean-weather"

WIND_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdQCwindproducts3day.nc"
WIND_QUERY = (
    "wind_u[(last)][(10.0)][(-80):3:(80)][(-179):3:(179)],"
    "wind_v[(last)][(10.0)][(-80):3:(80)][(-179):3:(179)]"
)
WIND_PAGE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdQCwindproducts3day.html"
CURRENT_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/miamicurrents.nc"
CURRENT_QUERY = (
    "u_current[(last)][(-64):5:(64)][(-179):5:(179)],"
    "v_current[(last)][(-64):5:(64)][(-179):5:(179)]"
)
CURRENT_PAGE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/miamicurrents.html"

LICENSE = {
    "name": "Public domain / free use & redistribution (NOAA CoastWatch)",
    "url": "https://www.noaa.gov/information-technology/open-data-dissemination",
    "attribution": "NOAA CoastWatch ERDDAP (Metop-C ASCAT / CoastWatch AOML near-real-time products)",
    "redistributable": True,
    "notes": "NOAA/CoastWatch data may be used and redistributed for free; provided without warranty of accuracy or fitness for navigation.",
}

WIND_THRESHOLDS = [(5.0, "w1"), (7.0, "w2"), (9.0, "w3"), (11.0, "w4"), (999.0, "w5")]
CURRENT_THRESHOLDS = [(0.14, "c1"), (0.22, "c2"), (0.35, "c3"), (999.0, "c4")]


def fetch_netcdf(
    base: str, query: str, target: Path, attempts: int = 3, base_delay: float = 2.0
) -> Path:
    """Download a NetCDF slice atomically with exponential-backoff retries."""
    if attempts < 1:
        raise ValueError("attempts must be positive")
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"{base}?{query}"
    request = urllib.request.Request(url, headers={"User-Agent": "storytelling-map-atlas/1"})
    for attempt in range(attempts):
        with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as fh:
            tmp = Path(fh.name)
        try:
            with urllib.request.urlopen(request, timeout=180) as response, tmp.open("wb") as out:
                shutil.copyfileobj(response, out)
            size = tmp.stat().st_size
            with tmp.open("rb") as check_fh:
                magic = check_fh.read(4)
            if size < 4 or not (magic[:3] == b"CDF" or magic == b"\x89HDF"):
                raise ValueError(f"downloaded payload from {base} is not a valid NetCDF file (magic={magic!r})")
            tmp.replace(target)
            label = target.relative_to(REPO_ROOT) if target.is_relative_to(REPO_ROOT) else target
            print(f"[fetch] {label} ({size/1024:.1f} KB)")
            return target
        except Exception:
            if attempt + 1 >= attempts:
                raise
            time.sleep(base_delay * (2 ** attempt))
        finally:
            tmp.unlink(missing_ok=True)
    raise RuntimeError("unreachable")


def _write_geojson_atomic(target: Path, features: list[dict]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as fh:
        tmp = Path(fh.name)
    try:
        write_geojson(tmp, features)
        tmp.replace(target)
    finally:
        tmp.unlink(missing_ok=True)


def _read_cf_var(nc, name: str) -> np.ndarray:
    """Read a NetCDF variable applying CF _FillValue/missing_value and scale/offset."""
    var = nc.variables[name]
    attrs = getattr(var, "_attributes", {}) or {}
    arr = np.asarray(var.data, dtype=np.float64).squeeze()
    invalid = np.zeros(arr.shape, dtype=bool)
    for key in ("_FillValue", "missing_value"):
        if key not in attrs:
            continue
        raw_vals = np.asarray(attrs[key], dtype=np.float64).reshape(-1)
        for fill in raw_vals:
            if np.isnan(fill):
                invalid |= np.isnan(arr)
            else:
                invalid |= np.isclose(arr, fill, rtol=1e-6, atol=1e-6)
    arr = np.where(invalid | ~np.isfinite(arr), np.nan, arr)
    scale = attrs.get("scale_factor")
    offset = attrs.get("add_offset")
    if scale is not None:
        arr = arr * float(np.asarray(scale).reshape(-1)[0])
    if offset is not None:
        arr = arr + float(np.asarray(offset).reshape(-1)[0])
    return np.where(arr < -900.0, np.nan, arr)


def decode_time(value) -> str:
    seconds = float(np.asarray(value).reshape(-1)[0])
    return dt.datetime.fromtimestamp(seconds, tz=dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_wind(path: Path):
    with netcdf_file(str(path), "r", mmap=False) as nc:
        time_data = nc.variables["time"].data
        lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
        lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
        u = _read_cf_var(nc, "wind_u")
        v = _read_cf_var(nc, "wind_v")
    return decode_time(time_data), lat, lon, u, v


def load_currents(path: Path):
    with netcdf_file(str(path), "r", mmap=False) as nc:
        time_data = nc.variables["time"].data
        lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
        lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
        u = _read_cf_var(nc, "u_current")
        v = _read_cf_var(nc, "v_current")
    return decode_time(time_data), lat, lon, u, v


def stage_wind():
    source_time, lat, lon, u, v = load_wind(
        fetch_netcdf(WIND_BASE, WIND_QUERY, CACHE_DIR / "ascat_wind_3day_latest.nc")
    )
    features, stats = build_streamlines(
        u,
        v,
        lat,
        lon,
        min_speed=3.0,
        speed_thresholds=WIND_THRESHOLDS,
        class_prefix="w",
        source_time=source_time,
        id_prefix="wind",
        step_deg=1.45,
        max_steps=15,
        max_lines=150,
        min_points=4,
        seed_lat_step=6.5,
        seed_lon_step=8.0,
    )
    target = OUT_DIR / "ocean-wind-streamlines.geojson"
    _write_geojson_atomic(target, features)
    print(f"[wind] {source_time} · {stats['lines']} streamlines / {stats['points']} points")
    return source_time, target


def stage_currents():
    source_time, lat, lon, u, v = load_currents(
        fetch_netcdf(CURRENT_BASE, CURRENT_QUERY, CACHE_DIR / "miami_currents_latest.nc")
    )
    features, stats = build_streamlines(
        u,
        v,
        lat,
        lon,
        min_speed=0.08,
        speed_thresholds=CURRENT_THRESHOLDS,
        class_prefix="c",
        source_time=source_time,
        id_prefix="current",
        step_deg=1.2,
        max_steps=17,
        max_lines=150,
        min_points=4,
        seed_lat_step=4.0,
        seed_lon_step=6.0,
        smooth_passes=1,
    )
    target = OUT_DIR / "ocean-current-streamlines.geojson"
    _write_geojson_atomic(target, features)
    print(f"[currents] {source_time} · {stats['lines']} streamlines / {stats['points']} points")
    return source_time, target


def main():
    wind_time, _ = stage_wind()
    current_time, _ = stage_currents()
    wind_entry, _ = entry_builders("global-layers", wind_time[:10])
    current_entry, _ = entry_builders("global-layers", current_time[:10])
    entries = [
        wind_entry(
            "world-ocean-wind-streamlines",
            "Near-real-time ocean surface wind streamlines (Metop-C ASCAT, 10 m, 3-day composite)",
            "Streamlines integrated from NOAA CoastWatch Metop-C ASCAT merged ocean surface wind vectors (10 m, 3-day composite, 0.33° grid, ocean only). Colored by mean wind speed; time snapshot in properties.",
            "ocean-wind-streamlines.geojson",
            ["LineString", "MultiLineString"],
            {
                "id": {"type": "string"},
                "speed_ms": {"type": "number", "unit": "m/s"},
                "speed_class": {"type": "string"},
                "source_time": {"type": "string"},
            },
            {
                "title": "NOAA CoastWatch ERDDAP — Metop-C ASCAT Merged Ocean Surface Winds (3-day composite)",
                "publisher": "NOAA/NESDIS CoastWatch / NOAA NMFS SWFSC ERD",
                "url": WIND_PAGE,
                "accessedAt": wind_time[:10],
            },
            LICENSE,
            ["global", "wind", "meteorology", "ocean", "streamlines", "near-real-time", "reusable"],
            [
                f"Near-real-time 3-day satellite composite snapshot ({wind_time}); ASCAT ocean-only winds, land/sea-ice gaps masked; not a forecast or marine navigation product; refresh with refresh_ocean_weather.py."
            ],
        ),
        current_entry(
            "world-ocean-current-streamlines",
            "Near-real-time geostrophic surface current streamlines (NOAA CoastWatch, global)",
            "Streamlines integrated from NOAA CoastWatch Near Real Time Geostrophic Currents (u_current/v_current, global, altimetry + mean dynamic topography). Colored by mean current speed; time snapshot in properties.",
            "ocean-current-streamlines.geojson",
            ["LineString", "MultiLineString"],
            {
                "id": {"type": "string"},
                "speed_ms": {"type": "number", "unit": "m/s"},
                "speed_class": {"type": "string"},
                "source_time": {"type": "string"},
            },
            {
                "title": "NOAA CoastWatch ERDDAP — Near Real Time Geostrophic Currents",
                "publisher": "NOAA CoastWatch Caribb / NOAA AOML",
                "url": CURRENT_PAGE,
                "accessedAt": current_time[:10],
            },
            LICENSE,
            ["global", "ocean", "currents", "geostrophic", "streamlines", "near-real-time", "reusable"],
            [
                f"Near-real-time altimetry-derived geostrophic surface currents snapshot ({current_time}); excludes wind-driven/Ekman and tidal components, coverage limited to ~64.7°N–64.7°S and valid ocean cells; display only; refresh with refresh_ocean_weather.py."
            ],
        ),
    ]
    update_registry(REPO_ROOT, entries)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Refresh near-real-time ocean wind and current layers.")
    parser.add_argument(
        "--with-vector-fields",
        action="store_true",
        help="Also run build_vector_fields.py to refresh atlas-vector-field-v1 RGBA PNGs and manifest.json.",
    )
    args = parser.parse_args()
    main()
    if args.with_vector_fields:
        import build_vector_fields

        raise SystemExit(build_vector_fields.main())
