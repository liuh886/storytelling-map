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

import datetime as dt
import sys
import urllib.request
from pathlib import Path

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


def fetch_netcdf(base: str, query: str, target: Path) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"{base}?{query}"
    request = urllib.request.Request(url, headers={"User-Agent": "storytelling-map-atlas/1"})
    with urllib.request.urlopen(request, timeout=180) as response:
        data = response.read()
    target.write_bytes(data)
    print(f"[fetch] {target.relative_to(REPO_ROOT)} ({len(data)/1024:.1f} KB)")
    return target


def decode_time(value) -> str:
    seconds = float(np.asarray(value).reshape(-1)[0])
    return dt.datetime.fromtimestamp(seconds, tz=dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_wind(path: Path):
    with netcdf_file(str(path), "r", mmap=False) as nc:
        time = nc.variables["time"].data
        lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
        lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
        u = np.asarray(nc.variables["wind_u"].data, dtype=np.float64).squeeze()
        v = np.asarray(nc.variables["wind_v"].data, dtype=np.float64).squeeze()
    u = np.where(u < -900.0, np.nan, u)
    v = np.where(v < -900.0, np.nan, v)
    return decode_time(time), lat, lon, u, v


def load_currents(path: Path):
    with netcdf_file(str(path), "r", mmap=False) as nc:
        time = nc.variables["time"].data
        lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
        lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
        u = np.asarray(nc.variables["u_current"].data, dtype=np.float64).squeeze()
        v = np.asarray(nc.variables["v_current"].data, dtype=np.float64).squeeze()
    u = np.where(u < -900.0, np.nan, u)
    v = np.where(v < -900.0, np.nan, v)
    return decode_time(time), lat, lon, u, v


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
    write_geojson(target, features)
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
    write_geojson(target, features)
    print(f"[currents] {source_time} · {stats['lines']} streamlines / {stats['points']} points")
    return source_time, target


def main():
    wind_time, _ = stage_wind()
    current_time, _ = stage_currents()
    geojson_entry, _ = entry_builders("global-layers", "2026-12-23")
    natural_source = "https://coastwatch.pfeg.noaa.gov/erddap"
    entries = [
        geojson_entry(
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
        geojson_entry(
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
    main()
