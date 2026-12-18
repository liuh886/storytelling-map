#!/usr/bin/env python3
"""Prepare the public-data layers for the Map Atlas Europe atlas pilots.

Everything is fetched from public sources and cached locally under
`atlas-data/.cache/europe-atlas/`; derived GeoJSON / raster datasets are written
to `atlas-data/datasets/europe/`.  Re-run stages independently:

    python atlas-data/scripts/prepare_europe_atlas.py all
    python atlas-data/scripts/prepare_europe_atlas.py basemap bathymetry heatflow vectors

Public sources
--------------
* Natural Earth 1:50m Admin 0 countries (Public Domain) — basemap + graticule.
* NOAA ETOPO1 1 arc-minute global relief via NOAA CoastWatch ERDDAP (Public
  Domain) — bathymetry raster + 0–5 m shallow-zone mask.
* IHFC Global Heat Flow Database R2024 (CC BY 4.0) — heat-flow samples,
  interpolated locally with inverse-distance weighting for a demonstrative
  surface.
* Curated vector overlays (basins, project markers, callouts, pipeline
  corridor) are simplified, illustrative geometry compiled in this script;
  they are not official licence boundaries or investment-grade project maps.

No commercial tiles, API keys or external requests are used by the built maps.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.io import netcdf_file
from scipy.spatial import cKDTree
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, mapping
from shapely.ops import unary_union

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "europe"
CACHE_DIR = DATA_ROOT / ".cache" / "europe-atlas"

NE_COUNTRIES_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
    "geojson/ne_50m_admin_0_countries.geojson"
)
ETOPO_NC_URL = (
    "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc"
    "?altitude%5B(33):1:(65)%5D%5B(-14):1:(42)%5D"
)
IHFC_RAR_URL = (
    "https://www.heatflow.world/fileadmin/downloads/"
    "_DATA_ACCESS_Download_R2024_shapefile.rar"
)

EUROPE_BBOX = (-32.0, 24.0, 62.0, 74.0)  # basemap clip [west, south, east, north]
BATHY_BOUNDS = (-14.0, 33.0, 42.0, 65.0)
HEATFLOW_BOUNDS = (-14.0, 34.0, 42.0, 65.0)


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def ensure_dirs():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)


def download(url: str, target: Path) -> Path:
    if target.exists() and target.stat().st_size > 0:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    print(f"[download] {url} -> {target}")
    req = urllib.request.Request(url, headers={"User-Agent": "storytelling-map-europe-atlas/0.1"})
    tmp = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as fh:
        shutil.copyfileobj(resp, fh)
    tmp.replace(target)
    return target


def write_geojson(path: Path, features: list[dict]):
    fc = {"type": "FeatureCollection", "features": features}
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(fc, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"[write] {path} ({len(features)} features, {path.stat().st_size/1024:.1f} KB)")


def feature(geom, properties: dict, fid: str | None = None):
    f = {"type": "Feature", "geometry": mapping(geom), "properties": properties}
    if fid:
        f["id"] = fid
    return f


def hex_rgb(hex_color: str):
    h = hex_color.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def color_ramp(values: np.ndarray, stops: list[tuple[float, str]]) -> np.ndarray:
    """Piecewise linear RGB ramp; stops = [(value, '#rrggbb'), ...]."""
    xs = np.array([s[0] for s in stops], dtype=np.float64)
    cols = np.array([hex_rgb(s[1]) for s in stops], dtype=np.float64)
    out = np.zeros(values.shape + (3,), dtype=np.float64)
    for c in range(3):
        out[..., c] = np.interp(values, xs, cols[:, c])
    return out


# --------------------------------------------------------------------------
# stage: basemap + graticule (Natural Earth 1:50m, Public Domain)
# --------------------------------------------------------------------------
def stage_basemap():
    ensure_dirs()
    ne_path = download(NE_COUNTRIES_URL, CACHE_DIR / "ne_50m_admin_0_countries.geojson")
    raw = json.loads(ne_path.read_text(encoding="utf-8"))
    clip = box(*EUROPE_BBOX)
    features = []
    for f in raw["features"]:
        props = f.get("properties") or {}
        geom = f.get("geometry")
        if not geom:
            continue
        try:
            poly = Polygon() if geom["type"] == "Polygon" else None
            from shapely.geometry import shape

            shp = shape(geom)
            if not shp.intersects(clip):
                continue
            clipped = shp.intersection(clip)
            if clipped.is_empty:
                continue
            simplified = clipped.simplify(0.015, preserve_topology=True)
            iso = props.get("ISO_A3")
            if not iso or iso == "-99":
                iso = props.get("ADM0_A3") or props.get("SOV_A3") or ""
            features.append(
                feature(
                    simplified,
                    {
                        "name": props.get("ADMIN") or props.get("NAME") or "",
                        "name_zh": props.get("NAME_ZH") or props.get("NAME") or "",
                        "iso_a3": iso,
                    },
                    iso or None,
                )
            )
        except Exception as exc:  # pragma: no cover - defensive for odd geometries
            print(f"[skip] {props.get('ADMIN')}: {exc}")
    write_geojson(OUT_DIR / "countries-50m-europe.geojson", features)

    west, south, east, north = EUROPE_BBOX
    lines = []
    for lon in range(int(math.ceil(west / 2) * 2), int(east) + 1, 2):
        lines.append(
            feature(
                LineString([(lon, south), (lon, north)]),
                {"axis": "meridian", "value": lon},
                f"meridian-{lon}",
            )
        )
    for lat in range(int(math.ceil(south / 2) * 2), int(north) + 1, 2):
        lines.append(
            feature(
                LineString([(west, lat), (east, lat)]),
                {"axis": "parallel", "value": lat},
                f"parallel-{lat}",
            )
        )
    write_geojson(OUT_DIR / "graticule-2deg-europe.geojson", lines)


# --------------------------------------------------------------------------
# stage: ETOPO1 bathymetry raster + shallow-zone polygons (NOAA, Public Domain)
# --------------------------------------------------------------------------
def load_etopo():
    nc_path = download(ETOPO_NC_URL, CACHE_DIR / "etopo1-europe-1min.nc")
    nc = netcdf_file(str(nc_path), "r", mmap=False)
    lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
    lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
    alt = np.asarray(nc.variables["altitude"].data, dtype=np.float64)
    nc.close()
    return lat, lon, alt


def render_bathymetry(lat, lon, alt, target: Path):
    # north at top row
    depth = np.minimum(alt, 0.0)  # <= 0
    ocean = alt < 0.0
    # sqrt-of-depth ramp keeps the shelf and Danish straits legible instead of
    # collapsing the upper 100 m into one navy tone.
    depth_stops = [
        (0, "#e9f5f2"),
        (3, "#cdebf0"),
        (10, "#a2dae8"),
        (25, "#74c2dd"),
        (60, "#4aa1cb"),
        (150, "#3182b5"),
        (400, "#23629b"),
        (1000, "#1b4c82"),
        (2500, "#15376a"),
        (5556, "#0d2248"),
    ]
    stops = [(math.sqrt(d), c) for d, c in depth_stops]
    rgb = color_ramp(np.sqrt(-depth), stops)
    # soft NW hillshade from smoothed elevation
    from scipy.ndimage import gaussian_filter

    smooth = gaussian_filter(alt, sigma=2.2)
    gy, gx = np.gradient(smooth)
    # light from NW
    shade = np.clip(0.5 + (-gx + gy) * 0.012, 0.0, 1.0)
    factor = 0.90 + 0.18 * shade
    rgb = np.clip(rgb * factor[..., None], 0, 255)
    alpha = np.where(ocean, 255.0, 0.0)
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    # flip vertically so row 0 = north
    rgba = rgba[::-1, :, :]
    img = Image.fromarray(rgba, mode="RGBA")
    if target.suffix.lower() == ".webp":
        img.save(target, quality=86, method=6)
    else:
        img.save(target, optimize=True)
    print(f"[write] {target} ({target.stat().st_size/1024:.1f} KB)")


def extract_shallow_polygons(lat, lon, alt):
    """Extract 0–5 m shallow-water zones from ETOPO cells (vector cell union)."""
    import shapely

    # Work on a 2-arc-minute grid for tractable polygon extraction.
    step = 2
    lat_s = lat[::step]
    lon_s = lon[::step]
    alt_s = alt[::step, ::step]
    mask = (alt_s < 0) & (alt_s >= -5)
    dlat = float(lat_s[1] - lat_s[0])
    dlon = float(lon_s[1] - lon_s[0])
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        print("[shallow] no cells in 0–5 m range")
        return []
    box_xmin = lon_s[xs] - dlon / 2
    box_xmax = lon_s[xs] + dlon / 2
    box_ymin = lat_s[ys] - dlat / 2
    box_ymax = lat_s[ys] + dlat / 2
    boxes = shapely.box(box_xmin, box_ymin, box_xmax, box_ymax)
    merged = shapely.coverage_union_all(boxes)
    parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
    clip = box(BATHY_BOUNDS[0], BATHY_BOUNDS[1], BATHY_BOUNDS[2], BATHY_BOUNDS[3])
    out = []
    for p in parts:
        if p.is_empty:
            continue
        sp = p.simplify(0.018, preserve_topology=True)
        if sp.is_empty or sp.area < 0.006:
            continue
        q = sp.intersection(clip)
        if not q.is_empty:
            out.append(q)
    out.sort(key=lambda g: -g.area)
    print(f"[shallow] {int(mask.sum())} cells -> {len(out)} polygons (2' grid)")
    return out


def stage_bathymetry():
    ensure_dirs()
    lat, lon, alt = load_etopo()
    render_bathymetry(lat, lon, alt, OUT_DIR / "bathymetry-europe.webp")
    polys = extract_shallow_polygons(lat, lon, alt)
    feats = [
        feature(p, {"zone": "shallow_0_5m", "depthClass": "0–5 m"}, f"shallow-{i}")
        for i, p in enumerate(polys)
    ]
    write_geojson(OUT_DIR / "shallow-0-5m-europe.geojson", feats)


# --------------------------------------------------------------------------
# stage: IHFC heat-flow surface (IHFC R2024, CC BY 4.0)
# --------------------------------------------------------------------------
def parse_ihfc_dbf(dbf_path: Path, bbox):
    f = open(dbf_path, "rb")
    header = f.read(32)
    nrec = struct.unpack("<I", header[4:8])[0]
    hlen = struct.unpack("<H", header[8:10])[0]
    rlen = struct.unpack("<H", header[10:12])[0]
    fields = []
    while True:
        d = f.read(32)
        if not d or d[0] == 0x0D:
            break
        fields.append((d[:11].split(b"\0")[0].decode("latin1"), chr(d[11]), d[16]))
    off = 1
    offs = {}
    for name, typ, ln in fields:
        offs[name] = (off, ln)
        off += ln
    f.seek(hlen)
    rows = []
    w, s, e, n = bbox
    for _ in range(nrec):
        rec = f.read(rlen)
        if len(rec) < rlen:
            break

        def get(name):
            o, ln = offs.get(name, (0, 0))
            return rec[o : o + ln].decode("latin1", "ignore").strip()

        try:
            lat = float(get("lat_NS") or "nan")
            lon = float(get("long_EW") or "nan")
            q = float(get("q") or "nan")
        except Exception:
            continue
        if not (math.isfinite(lat) and math.isfinite(lon) and math.isfinite(q)):
            continue
        if s <= lat <= n and w <= lon <= e:
            rows.append((lat, lon, q))
    f.close()
    return np.asarray(rows, dtype=np.float64)


def render_heatflow(target: Path):
    lat, lon, alt = load_etopo()
    dbf = CACHE_DIR / "ihfc" / "IHFC_2024_GHFDB.dbf"
    if not dbf.exists():
        rar = download(IHFC_RAR_URL, CACHE_DIR / "ihfc-r2024.rar")
        ex = CACHE_DIR / "ihfc"
        ex.mkdir(parents=True, exist_ok=True)
        seven_zip = shutil.which("7z") or shutil.which("7za") or shutil.which("7z.exe")
        if not seven_zip:
            alt_tool = Path(r"C:\Users\ZOZN109\scoop\shims\7z")
            if alt_tool.exists():
                seven_zip = str(alt_tool)
        if not seven_zip:
            raise RuntimeError("7z is required to unpack the IHFC shapefile archive")
        subprocess.run([seven_zip, "x", "-y", f"-o{ex}", str(rar)], check=True, stdout=subprocess.DEVNULL)
    # Europe points, robust range filter for the illustrative interpolated surface.
    pts = parse_ihfc_dbf(dbf, (-20.0, 32.0, 48.0, 66.0))
    keep = (pts[:, 2] >= 20.0) & (pts[:, 2] <= 160.0)
    pts = pts[keep]
    print(f"[heatflow] {len(pts)} IHFC samples in Europe bbox (q 20–160 mW/m²)")

    w, s, e, n = HEATFLOW_BOUNDS
    cell = 1.0 / 30.0  # 0.0333° ≈ 2 arc-minutes
    gw = int(round((e - w) / cell)) + 1
    gh = int(round((n - s) / cell)) + 1
    glon = np.linspace(w, e, gw)
    glat = np.linspace(s, n, gh)
    gx, gy = np.meshgrid(glon, glat)
    tree = cKDTree(pts[:, 1::-1])  # (lon, lat)
    k = 32
    dist, idx = tree.query(np.column_stack([gx.ravel(), gy.ravel()]), k=k)
    weights = 1.0 / np.maximum(dist, 0.03) ** 2
    vals = pts[idx, 2]
    qgrid = (weights * vals).sum(axis=1) / weights.sum(axis=1)
    qgrid = qgrid.reshape(gh, gw)
    from scipy.ndimage import gaussian_filter

    qgrid = gaussian_filter(qgrid, sigma=1.4)

    stops = [
        (30, "#2e5f7a"),
        (42, "#5f95ad"),
        (52, "#9dc0bf"),
        (62, "#ded9ae"),
        (72, "#f0cd88"),
        (84, "#e9a35f"),
        (98, "#d47544"),
        (112, "#b74a34"),
        (130, "#86282a"),
    ]
    rgb = color_ramp(qgrid, stops)
    # subtle relief shading from ETOPO
    from scipy.ndimage import map_coordinates

    # sample ETOPO at heat-flow grid (nearest index)
    dlat = lat[1] - lat[0]
    dlon = lon[1] - lon[0]
    iy = np.clip(np.rint((gy - lat[0]) / dlat).astype(int), 0, len(lat) - 1)
    ix = np.clip(np.rint((gx - lon[0]) / dlon).astype(int), 0, len(lon) - 1)
    alt_g = alt[iy, ix]
    land = alt_g > 0.0
    gy2, gx2 = np.gradient(gaussian_filter(alt_g, sigma=1.2))
    shade = np.clip(0.5 + (-gx2 + gy2) * 0.03, 0.0, 1.0)
    rgb = np.clip(rgb * (0.93 + 0.14 * shade)[..., None], 0, 255)
    alpha = np.where(land, 255.0, 0.0)
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)[::-1, :, :]
    img = Image.fromarray(rgba, mode="RGBA")
    if target.suffix.lower() == ".webp":
        img.save(target, quality=86, method=6)
    else:
        img.save(target, optimize=True)
    print(
        f"[write] {target} ({target.stat().st_size/1024:.1f} KB, "
        f"q range {qgrid.min():.1f}–{qgrid.max():.1f} mW/m²)"
    )
    # Optional sample catalogue for provenance/reuse (public points).
    return pts, qgrid


def stage_heatflow():
    ensure_dirs()
    render_heatflow(OUT_DIR / "heatflow-europe.webp")


# --------------------------------------------------------------------------
# geometry helpers for curated illustrative vectors
# --------------------------------------------------------------------------
def ellipse(cx, cy, rx, ry, rot=0.0, n=28, wobble=0.0, seed=0.0):
    coords = []
    for i in range(n):
        t = 2 * math.pi * i / n
        r = 1 + wobble * math.sin(3 * t + seed) + 0.5 * wobble * math.cos(5 * t - seed)
        x = rx * r * math.cos(t)
        y = ry * r * math.sin(t)
        a = math.radians(rot)
        coords.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
    return Polygon(coords)


def buffer_line(coords, width_deg, cap="round"):
    line = LineString(coords)
    return line.buffer(width_deg, cap_style="round" if cap == "round" else "flat", join_style="round")


def rotated_rect(cx, cy, half_w, half_h, rot=0.0):
    a = math.radians(rot)
    pts = []
    for dx, dy in [(-half_w, -half_h), (half_w, -half_h), (half_w, half_h), (-half_w, half_h)]:
        pts.append((cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a)))
    return Polygon(pts)


# --------------------------------------------------------------------------
# stage: curated geothermal / TZ / CEE layers
# --------------------------------------------------------------------------
def stage_vectors():
    ensure_dirs()
    # ------------------------------------------------------------------ geothermal basins (illustrative outlines)
    basins = [
        ("paris-basin", "巴黎盆地", "Paris Basin", ellipse(2.3, 48.7, 4.0, 2.4, -8, wobble=0.05, seed=1.0)),
        ("upper-rhine", "上莱茵地堑", "Upper Rhine Graben", ellipse(8.05, 48.8, 0.75, 1.5, -5, wobble=0.04, seed=2.0)),
        ("north-german", "北德—波兰盆地", "North German–Polish Basin", ellipse(13.6, 52.8, 6.0, 1.5, 8, wobble=0.06, seed=3.0)),
        ("netherlands-basin", "荷兰盆地", "Netherlands Basin", ellipse(5.2, 52.5, 1.4, 1.1, 0, wobble=0.05, seed=4.0)),
        ("molasse", "磨拉石盆地", "Molasse Basin", ellipse(10.9, 47.85, 2.6, 0.55, 14, wobble=0.05, seed=5.0)),
        ("pannonian", "潘诺尼亚盆地", "Pannonian Basin", ellipse(19.4, 46.9, 3.1, 1.65, -6, wobble=0.06, seed=6.0)),
        ("vienna", "维也纳盆地", "Vienna Basin", ellipse(16.3, 48.05, 1.05, 0.85, -25, wobble=0.04, seed=7.0)),
        ("po-basin", "波河盆地", "Po Basin", ellipse(10.3, 45.15, 2.4, 0.6, -8, wobble=0.05, seed=8.0)),
    ]
    write_geojson(
        OUT_DIR / "geothermal-basins.geojson",
        [
            feature(
                geom,
                {"id": bid, "name_zh": zh, "name_en": en, "category": "basin"},
                bid,
            )
            for bid, zh, en, geom in basins
        ],
    )

    # ------------------------------------------------------------------ geothermal sites
    sites = [
        ("paris-geoscan", "巴黎 · GEOSCAN", "Paris GEOSCAN", "public3d", 2.35, 48.86, "城市地热三维勘查（法兰西岛）"),
        ("nl-scan", "荷兰 · SCAN", "Netherlands SCAN", "public3d", 5.45, 52.35, "全国陆上地震框架计划"),
        ("ruhr", "鲁尔地热", "Ruhr geothermal", "public3d", 7.05, 51.45, "老工业区地热供暖与三维勘探"),
        ("upper-rhine-vulcan", "上莱茵 · Vulcan", "Upper Rhine Vulcan", "private3d", 8.15, 49.35, "上莱茵地堑锂—地热联产项目"),
        ("thurgau", "瑞士 · 图尔高", "Thurgau 3D", "public3d", 9.05, 47.58, "瑞士北部深层地热三维勘查"),
        ("munich-gigam", "慕尼黑 · GIGA-M", "Munich GIGA-M", "public3d", 11.55, 48.15, "巴伐利亚磨拉石盆地地热供暖"),
        ("berlin", "柏林周边", "Berlin/Brandenburg", "public3d", 13.45, 52.4, "北德盆地深层地热与卤水勘查"),
        ("altmark", "阿尔特马克", "Altmark", "private3d", 11.75, 52.85, "深层卤水与地热资源勘查"),
        ("vienna", "维也纳盆地", "Vienna Basin", "public3d", 16.35, 48.2, "盆地地热供暖与油气井复用"),
        ("budapest", "潘诺尼亚 · 布达佩斯", "Budapest", "public3d", 19.08, 47.52, "高温地热供暖系统"),
        ("szeged", "塞格德", "Szeged", "private3d", 20.18, 46.28, "高温地热田综合利用"),
        ("larderello", "托斯卡纳 · 拉德瑞罗", "Larderello", "field", 10.62, 43.25, "传统干蒸汽地热发电区"),
    ]
    write_geojson(
        OUT_DIR / "geothermal-sites.geojson",
        [
            feature(
                Point(lon, lat),
                {
                    "id": sid,
                    "name": name,
                    "name_en": en,
                    "category": cat,
                    "lon": lon,
                    "lat": lat,
                    "summary": summary,
                },
                sid,
            )
            for sid, name, en, cat, lon, lat, summary in sites
        ],
    )

    # ------------------------------------------------------------------ geothermal callouts & region labels
    # geometry = anchor at the site; label_lon/label_lat positions the box.
    site_lookup = {s[0]: s for s in sites}
    geo_callouts = [
        # id, anchor site id, label lon, lat, text, sub, tone
        ("paris", "paris-geoscan", -2.9, 49.99, "巴黎 · GEOSCAN", "城市地热 3D 勘查", "blue"),
        ("nl", "nl-scan", 0.6, 53.8, "荷兰 · SCAN", "陆上地震框架计划", "blue"),
        ("ruhr", "ruhr", 4.6, 53.35, "鲁尔 · 地热 3D", "工业区供暖转型", "blue"),
        ("rhine", "upper-rhine-vulcan", 5.0, 50.35, "上莱茵 · Vulcan", "锂—地热联产项目", "green"),
        ("thurgau", "thurgau", 6.0, 45.4, "瑞士 · 图尔高", "深层地热 3D 勘查", "blue"),
        ("munich", "munich-gigam", 12.6, 45.35, "慕尼黑 · GIGA-M", "磨拉石盆地地热供暖", "blue"),
        ("berlin", "berlin", 17.4, 54.75, "北德盆地 · 柏林周边", "深层地热与卤水勘查", "blue"),
        ("altmark", "altmark", 8.2, 55.2, "阿尔特马克", "深层卤水—地热勘查", "green"),
        ("vienna", "vienna", 21.4, 50.65, "维也纳盆地", "城市地热供暖", "blue"),
        ("budapest", "budapest", 24.0, 48.3, "潘诺尼亚 · 布达佩斯", "高温地热供暖", "blue"),
        ("szeged", "szeged", 23.9, 46.65, "塞格德", "高温地热田", "green"),
        ("larderello", "larderello", 14.2, 43.1, "托斯卡纳 · 拉德瑞罗", "干蒸汽地热发电区", "red"),
    ]
    geo_labels = []
    for lid, sid, llon, llat, text, sub, tone in geo_callouts:
        anchor = site_lookup[sid]
        geo_labels.append(
            feature(
                Point(anchor[4], anchor[5]),
                {
                    "id": f"callout-{lid}",
                    "text": text,
                    "sub": sub,
                    "tone": tone,
                    "size": "sm",
                    "leader": True,
                    "label_lon": llon,
                    "label_lat": llat,
                },
                f"callout-{lid}",
            )
        )
    # country & sea labels (plain)
    plain_geo = [
        ("法国", 2.1, 46.5, "plain"),
        ("德国", 10.6, 51.05, "plain"),
        ("波兰", 19.3, 52.1, "plain"),
        ("意大利", 12.3, 42.4, "plain"),
        ("英国", -2.0, 53.2, "plain"),
        ("奥地利", 14.2, 47.55, "plain"),
        ("匈牙利", 18.1, 47.0, "plain"),
        ("捷克", 15.3, 49.8, "plain"),
        ("北欧", 7.4, 57.0, "plain"),
    ]
    for i, (text, lon, lat, tone) in enumerate(plain_geo):
        geo_labels.append(
            feature(
                Point(lon, lat),
                {"id": f"region-{i}", "text": text, "sub": "", "tone": tone, "size": "sm", "leader": False},
                f"region-{i}",
            )
        )
    write_geojson(OUT_DIR / "geothermal-labels.geojson", geo_labels)

    # ------------------------------------------------------------------ TZ projects (Denmark public sites + illustrative Europe candidate zones)
    tz_projects = [
        # Denmark TZ sites (approximate, illustrative polygons; public project names)
        ("havnso", "Havnsø", "Havnsø TZ", "丹麦", "completed", "2025 完成", ellipse(11.25, 55.72, 0.20, 0.14, 20, wobble=0.05, seed=1)),
        ("gassum", "Gassum / Greenstore", "Gassum", "丹麦", "completed", "2025–26", ellipse(10.18, 56.58, 0.34, 0.18, -10, wobble=0.05, seed=2)),
        ("rodby", "Rødby / Ruby", "Rødby", "丹麦", "completed", "2025 完成", rotated_rect(11.35, 54.72, 0.28, 0.13, 15)),
        ("inez", "Inez", "Inez", "丹麦", "planned", "2026–28", ellipse(8.08, 56.42, 0.20, 0.14, 10, wobble=0.05, seed=4)),
        ("stenlille", "Stenlille", "Stenlille", "丹麦", "planned", "2027–28", ellipse(11.58, 55.60, 0.18, 0.12, -15, wobble=0.05, seed=5)),
        ("thorning", "Thorning", "Thorning", "丹麦", "planned", "2027–28", ellipse(9.32, 56.30, 0.19, 0.13, 10, wobble=0.05, seed=6)),
        ("jammerbugt", "Jammerbugt", "Jammerbugt", "丹麦", "planned", "2027–29", ellipse(9.62, 57.14, 0.26, 0.12, -20, wobble=0.05, seed=7)),
        ("lisa", "Lisa", "Lisa", "丹麦", "planned", "2027–29", ellipse(9.08, 57.48, 0.22, 0.11, -15, wobble=0.05, seed=8)),
        # Europe extension candidate zones (illustrative only)
        ("nl-wadden", "荷兰瓦登海沿岸", "Netherlands Wadden coast", "荷兰", "candidate", "欧洲扩展候选", ellipse(5.6, 53.25, 0.55, 0.16, -10, wobble=0.05, seed=11)),
        ("de-wadden", "德国瓦登海海岸", "German Wadden coast", "德国", "candidate", "欧洲扩展候选", ellipse(8.65, 54.02, 0.55, 0.15, -12, wobble=0.05, seed=12)),
        ("no-fjord", "挪威西南峡湾", "SW Norway fjords", "挪威", "candidate", "欧洲扩展候选", ellipse(5.3, 59.05, 0.45, 0.28, 20, wobble=0.06, seed=13)),
        ("uk-wash", "英国沃什湾", "The Wash, UK", "英国", "candidate", "欧洲扩展候选", ellipse(0.35, 53.0, 0.30, 0.14, 0, wobble=0.05, seed=14)),
        ("pl-gdansk", "波兰格但斯克湾", "Gdańsk Bay", "波兰", "candidate", "欧洲扩展候选", ellipse(18.9, 54.55, 0.42, 0.16, 10, wobble=0.05, seed=15)),
        ("lv-riga", "拉脱维亚里加湾", "Gulf of Riga", "拉脱维亚", "candidate", "欧洲扩展候选", ellipse(23.6, 57.55, 0.45, 0.18, -5, wobble=0.05, seed=16)),
        ("fr-atlantic", "法国大西洋浅岸", "French Atlantic coast", "法国", "candidate", "欧洲扩展候选", ellipse(-1.25, 46.2, 0.32, 0.17, -20, wobble=0.05, seed=17)),
        ("ie-irish", "爱尔兰海", "Irish Sea", "爱尔兰/英国", "candidate", "欧洲扩展候选", ellipse(-4.7, 53.55, 0.42, 0.18, 15, wobble=0.05, seed=18)),
        ("it-adriatic", "意大利北亚得里亚海", "N Adriatic", "意大利", "candidate", "欧洲扩展候选", ellipse(12.65, 45.2, 0.38, 0.13, -12, wobble=0.05, seed=19)),
    ]
    write_geojson(
        OUT_DIR / "tz-projects-europe.geojson",
        [
            feature(
                geom,
                {
                    "id": pid,
                    "name": name,
                    "name_zh": name,
                    "name_en": en,
                    "country": country,
                    "status": status,
                    "status_label": status_label,
                    "category": status,
                },
                pid,
            )
            for pid, name, en, country, status, status_label, geom in tz_projects
        ],
    )

    tz_anchor = {p[0]: p for p in tz_projects}
    tz_labels = [
        # aggregate Denmark cluster callout
        ("dk-cluster", "havnso", 7.6, 55.0, "丹麦 · 北海 TZ 项目集群", "8 个区块 · 2025–2029", "blue"),
        ("no-fjord", "no-fjord", 1.3, 57.5, "挪威 · 西南峡湾", "扩展候选区（示意）", "slate"),
        ("nl-wadden", "nl-wadden", 2.9, 52.0, "荷兰 · 瓦登海沿岸", "扩展候选区（示意）", "slate"),
        ("de-wadden", "de-wadden", 13.4, 54.6, "德国 · 瓦登海海岸", "扩展候选区（示意）", "slate"),
        ("uk-wash", "uk-wash", -2.2, 52.6, "英国 · 沃什湾", "扩展候选区（示意）", "slate"),
        ("pl-gdansk", "pl-gdansk", 21.6, 53.2, "波兰 · 格但斯克湾", "扩展候选区（示意）", "slate"),
        ("lv-riga", "lv-riga", 25.9, 58.9, "拉脱维亚 · 里加湾", "扩展候选区（示意）", "slate"),
        ("fr-atlantic", "fr-atlantic", 1.4, 45.1, "法国 · 大西洋浅岸", "扩展候选区（示意）", "slate"),
        ("it-adriatic", "it-adriatic", 15.2, 44.3, "意大利 · 北亚得里亚海", "扩展候选区（示意）", "slate"),
    ]
    tz_feats = []
    for lid, pid, llon, llat, text, sub, tone in tz_labels:
        anchor = tz_anchor[pid]
        # derive approximate polygon centroid
        c = anchor[6].centroid
        tz_feats.append(
            feature(
                Point(c.x, c.y),
                {
                    "id": f"callout-{lid}",
                    "text": text,
                    "sub": sub,
                    "tone": tone,
                    "size": "sm",
                    "leader": True,
                    "label_lon": llon,
                    "label_lat": llat,
                },
                f"callout-{lid}",
            )
        )
    plain_tz = [
        ("挪威", 8.8, 61.4, "plain"),
        ("瑞典", 15.2, 60.2, "plain"),
        ("芬兰", 26.5, 62.2, "plain"),
        ("丹麦", 9.3, 56.1, "plain"),
        ("德国", 10.4, 51.3, "plain"),
        ("波兰", 19.4, 52.4, "plain"),
        ("英国", -2.6, 54.0, "plain"),
        ("法国", 2.4, 47.1, "plain"),
        ("乌克兰", 31.0, 49.6, "plain"),
        ("北海", 3.6, 56.5, "sea"),
        ("波罗的海", 19.3, 57.2, "sea"),
    ]
    for i, (text, lon, lat, tone) in enumerate(plain_tz):
        tz_feats.append(
            feature(
                Point(lon, lat),
                {"id": f"region-{i}", "text": text, "sub": "", "tone": tone, "size": "sm", "leader": False},
                f"region-{i}",
            )
        )
    write_geojson(OUT_DIR / "tz-labels-europe.geojson", tz_feats)

    # ------------------------------------------------------------------ CEE/Ukraine basins
    carpathian_arc = buffer_line(
        [
            (19.2, 50.1),
            (21.2, 49.7),
            (23.2, 49.1),
            (25.0, 48.2),
            (26.6, 47.1),
            (27.8, 45.8),
            (28.8, 44.8),
        ],
        0.45,
    )
    cee_basins = [
        ("pannonian", "潘诺尼亚盆地", "Pannonian Basin", "pannonian", ellipse(18.9, 46.55, 4.0, 1.55, -8, wobble=0.05, seed=21)),
        ("vienna", "维也纳盆地", "Vienna Basin", "vienna", ellipse(16.25, 48.05, 1.15, 0.7, -25, wobble=0.04, seed=22)),
        ("transylvanian", "特兰西瓦尼亚盆地", "Transylvanian Basin", "transylvanian", ellipse(24.1, 46.5, 1.85, 1.05, -12, wobble=0.05, seed=23)),
        ("carpathian", "喀尔巴阡前山带", "Carpathian foredeep", "carpathian", carpathian_arc),
        ("moesian", "默西亚平台", "Moesian Platform", "moesian", ellipse(25.4, 43.85, 4.1, 0.95, 10, wobble=0.05, seed=24)),
        ("dnieper", "第聂伯—顿涅茨盆地", "Dnieper–Donets Basin", "dnieper", ellipse(33.6, 50.15, 5.2, 1.25, -16, wobble=0.06, seed=25)),
    ]
    write_geojson(
        OUT_DIR / "cee-basins.geojson",
        [
            feature(geom, {"id": bid, "name_zh": zh, "name_en": en, "category": cat}, bid)
            for bid, zh, en, cat, geom in cee_basins
        ],
    )

    # ------------------------------------------------------------------ CEE pipeline corridor (illustrative route)
    main_line = [
        (36.8, 49.45),
        (35.0, 49.65),
        (33.2, 49.95),
        (31.2, 50.35),
        (29.3, 50.3),
        (27.4, 50.25),
        (25.6, 50.05),
        (24.1, 49.75),
        (22.5, 48.95),
        (21.0, 48.55),
        (19.3, 48.1),
        (17.6, 48.2),
        (16.35, 48.2),
    ]
    branch = [(22.5, 48.95), (21.2, 47.9), (19.4, 47.55), (18.3, 46.9), (17.2, 45.8)]
    cee_lines = [
        ("corridor-main", "乌克兰—斯洛伐克—奥地利主干管廊", "corridor", main_line),
        ("corridor-south", "匈牙利—克罗地亚支线", "corridor", branch),
    ]
    write_geojson(
        OUT_DIR / "cee-pipelines.geojson",
        [
            feature(
                LineString(coords),
                {"id": lid, "name": name, "name_en": name, "category": cat},
                lid,
            )
            for lid, name, cat, coords in cee_lines
        ],
    )

    # ------------------------------------------------------------------ CEE points (oil/gas fields, UGS, 3D exploration blocks)
    points = []

    def add_point(pid, name, category, lon, lat, summary):
        points.append((pid, name, category, lon, lat, summary))

    # main oil & gas fields (illustrative cluster)
    for i, (lon, lat) in enumerate([(34.55, 49.95), (35.1, 49.72), (35.55, 49.55), (36.05, 49.32)]):
        add_point(f"field-poltava-{i}", "波尔塔瓦—哈尔科夫气田群", "field", lon, lat, "乌克兰东部主力气田群（示意位置）")
    add_point("field-pannonian-1", "潘诺尼亚油田群", "field", 19.8, 46.35, "潘诺尼亚盆地油气田（示意位置）")
    add_point("field-pannonian-2", "潘诺尼亚油田群", "field", 20.6, 46.65, "潘诺尼亚盆地油气田（示意位置）")
    add_point("field-transylvania", "特兰西瓦尼亚气田", "field", 24.2, 46.6, "罗马尼亚天然气产区（示意位置）")
    add_point("field-ploiesti", "普洛耶什蒂油气区", "field", 26.0, 45.0, "罗马尼亚传统油气区（示意位置）")
    add_point("field-slavonia", "斯拉沃尼亚油气区", "field", 17.75, 45.55, "克罗地亚萨瓦—德拉瓦油气区（示意位置）")

    # underground gas storage
    for i, (lon, lat) in enumerate([(23.8, 48.95), (24.45, 49.25), (23.3, 49.3)]):
        add_point(f"ugs-west-ukraine-{i}", "西乌克兰地下储气库群", "ugs", lon, lat, "西乌克兰储气库群（示意位置）")
    add_point("ugs-austria", "鲍姆加滕枢纽储气库", "ugs", 16.4, 47.95, "奥地利东部储气枢纽（示意位置）")
    add_point("ugs-hungary", "匈牙利储气库", "ugs", 18.5, 47.2, "匈牙利地下储气库（示意位置）")
    add_point("ugs-croatia", "克罗地亚储气库", "ugs", 17.0, 45.4, "克罗地亚地下储气库（示意位置）")
    add_point("ugs-romania", "罗马尼亚储气库", "ugs", 24.6, 45.75, "罗马尼亚地下储气库（示意位置）")
    add_point("ugs-ukraine-east", "乌克兰东部储气库", "ugs", 33.6, 48.8, "乌克兰东部地下储气库（示意位置）")

    # 3D exploration blocks
    add_point("block-ina-sava", "INA SAVA / DRAVA 陆上 3D", "block3d", 17.5, 45.75, "克罗地亚萨瓦—德拉瓦新区块（示意位置）")
    add_point("block-ina-drava", "INA SAVA / DRAVA 陆上 3D", "block3d", 18.45, 45.95, "克罗地亚萨瓦—德拉瓦新区块（示意位置）")
    add_point("block-cancambria", "CanCambria 3D 区块", "block3d", 19.1, 47.3, "匈牙利许可区块三维采集（示意位置）")
    add_point("block-romgaz-south", "OMV / Romgaz 南部陆上勘探带", "block3d", 24.2, 44.65, "罗马尼亚南部陆上三维勘探（示意位置）")
    add_point("block-romgaz", "Romgaz 多区块勘探", "block3d", 24.35, 46.2, "罗马尼亚多区块勘探计划（示意位置）")
    add_point("block-naftogaz-west", "Naftogaz 西部 3D 区块", "block3d", 24.3, 49.35, "乌克兰西部三维地震计划（示意位置）")
    add_point("block-ugv", "UGV 波尔塔瓦 3D 区块", "block3d", 34.8, 49.45, "波尔塔瓦地区三维地震区块（示意位置）")

    write_geojson(
        OUT_DIR / "cee-points.geojson",
        [
            feature(
                Point(lon, lat),
                {"id": pid, "name": name, "category": cat, "lon": lon, "lat": lat, "summary": summary},
                pid,
            )
            for pid, name, cat, lon, lat, summary in points
        ],
    )

    # ------------------------------------------------------------------ CEE callouts + plain labels
    cee_labels = []

    def add_callout(lid, anchor, llon, llat, text, sub, tone):
        cee_labels.append(
            feature(
                Point(anchor[0], anchor[1]),
                {
                    "id": f"callout-{lid}",
                    "text": text,
                    "sub": sub,
                    "tone": tone,
                    "size": "sm",
                    "leader": True,
                    "label_lon": llon,
                    "label_lat": llat,
                },
                f"callout-{lid}",
            )
        )

    add_callout("basin-dnieper", (33.6, 50.2), 31.5, 53.4, "第聂伯—顿涅茨盆地", "乌克兰主要油气产区", "orange")
    add_callout("field-poltava", (35.2, 49.7), 37.4, 51.4, "波尔塔瓦—哈尔科夫气田群", "东部天然气增储上产", "red")
    add_callout("block-ugv", (34.8, 49.45), 37.7, 49.3, "UGV 3D 区块", "波尔塔瓦地区三维地震", "green")
    add_callout("ugs-west", (23.9, 49.0), 19.6, 51.9, "西乌克兰地下储气库群", "欧洲重要储气枢纽", "blue")
    add_callout("basin-carpathian", (25.1, 48.15), 27.0, 49.6, "喀尔巴阡前山带", "前陆冲断带勘探", "purple")
    add_callout("basin-transylvania", (24.1, 46.5), 27.5, 46.9, "特兰西瓦尼亚盆地", "天然气与储气库", "teal")
    add_callout("basin-pannonian", (18.9, 46.55), 14.0, 47.2, "潘诺尼亚盆地", "成熟油气区与储气库", "amber")
    add_callout("basin-vienna", (16.25, 48.05), 12.8, 49.25, "维也纳盆地", "中欧油气与储气枢纽", "amber")
    add_callout("basin-moesian", (25.4, 43.85), 29.6, 43.35, "默西亚平台", "南部陆上勘探带", "teal")
    add_callout("block-ina", (17.9, 45.85), 12.8, 45.9, "INA SAVA / DRAVA 3D", "克罗地亚陆上新区块", "green")
    add_callout("block-cancambria", (19.1, 47.3), 20.9, 48.95, "CanCambria 3D 区块", "匈牙利许可区块", "green")
    add_callout("block-romgaz", (24.3, 44.65), 28.2, 45.3, "OMV / Romgaz 南部勘探带", "罗马尼亚陆上三维", "green")

    plain_cee = [
        ("波兰", 21.8, 52.25, "plain"),
        ("乌克兰", 31.0, 51.2, "plain"),
        ("斯洛伐克", 18.3, 49.3, "plain"),
        ("匈牙利", 17.6, 47.25, "plain"),
        ("奥地利", 14.1, 47.85, "plain"),
        ("罗马尼亚", 24.5, 45.85, "plain"),
        ("克罗地亚", 15.3, 45.15, "plain"),
        ("保加利亚", 25.1, 43.1, "plain"),
        ("黑海", 32.4, 43.6, "sea"),
        ("摩尔多瓦", 28.55, 47.45, "plain"),
    ]
    for i, (text, lon, lat, tone) in enumerate(plain_cee):
        cee_labels.append(
            feature(
                Point(lon, lat),
                {"id": f"region-{i}", "text": text, "sub": "", "tone": tone, "size": "sm", "leader": False},
                f"region-{i}",
            )
        )
    write_geojson(OUT_DIR / "cee-labels.geojson", cee_labels)


# --------------------------------------------------------------------------
# stage: register derived datasets in atlas-data/registry.json (sha256 + size)
# --------------------------------------------------------------------------
ACCESSED_AT = "2026-12-18"
NE_LICENSE = {
    "name": "Public Domain",
    "url": "https://www.naturalearthdata.com/about/terms-of-use/",
    "attribution": "Natural Earth",
    "redistributable": True,
}
ETOPO_LICENSE = {
    "name": "Public Domain (U.S. Government work)",
    "url": "https://www.ngdc.noaa.gov/mgg/global/global.html",
    "attribution": "NOAA National Centers for Environmental Information (ETOPO1)",
    "redistributable": True,
}
IHFC_LICENSE = {
    "name": "CC BY 4.0",
    "url": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "IHFC Global Heat Flow Database R2024",
    "redistributable": True,
    "notes": "Local inverse-distance interpolation is illustrative and differs from the official IHFC heat-flow map.",
}
CURATED_LICENSE = {
    "name": "CC0 1.0",
    "url": "https://creativecommons.org/publicdomain/zero/1.0/",
    "attribution": "Map Atlas Europe pilot (curated illustrative geometry)",
    "redistributable": True,
    "notes": "Simplified demonstrative geometry for a composable map layer; not an official licence boundary or investment map.",
}
CURATED_SOURCE = {
    "title": "Map Atlas Europe pilot — curated illustrative layer",
    "publisher": "Storytelling Map / Map Atlas",
    "url": "https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py",
    "accessedAt": ACCESSED_AT,
}


def geojson_entry(did, title, description, path, geometry_types, fields, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "geojson",
        "path": f"atlas-data/datasets/europe/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": geometry_types,
        "fields": fields,
        "source": source,
        "license": license_obj,
        "version": "2026-12-18",
        "tags": tags,
    }
    if caveats:
        entry["caveats"] = caveats
    return entry


def raster_entry(did, title, description, path, bounds, value_range, unit, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "raster",
        "path": f"atlas-data/datasets/europe/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": [],
        "bounds": bounds,
        "valueRange": value_range,
        "unit": unit,
        "source": source,
        "license": license_obj,
        "version": "2026-12-18",
        "tags": tags,
    }
    if caveats:
        entry["caveats"] = caveats
    return entry


def registry_definitions():
    ne_source = {
        "title": "Natural Earth 1:50m Admin 0 countries (Europe clip)",
        "publisher": "Natural Earth",
        "url": NE_COUNTRIES_URL,
        "accessedAt": ACCESSED_AT,
    }
    etopo_source = {
        "title": "NOAA ETOPO1 1 arc-minute relief — Europe subset (33–65°N, 14°W–42°E)",
        "publisher": "NOAA National Centers for Environmental Information",
        "url": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180",
        "accessedAt": ACCESSED_AT,
    }
    ihfc_source = {
        "title": "IHFC Global Heat Flow Database R2024",
        "publisher": "International Heat Flow Commission (IHFC)",
        "url": IHFC_RAR_URL,
        "accessedAt": ACCESSED_AT,
    }
    return [
        geojson_entry(
            "europe-countries-50m",
            "Natural Earth 1:50m countries — Europe clip",
            "Country polygons clipped to [32°W–62°E, 24°N–74°N] and simplified for offline report basemaps; carries Chinese and English names.",
            "countries-50m-europe.geojson",
            ["Polygon", "MultiPolygon"],
            {
                "name": {"type": "string", "description": "English administrative name"},
                "name_zh": {"type": "string", "description": "Chinese name"},
                "iso_a3": {"type": "string"},
            },
            ne_source,
            NE_LICENSE,
            ["basemap", "europe", "natural-earth"],
            ["Generalised 1:50m geometry; simplified tolerance 0.015° for web/report performance."],
        ),
        geojson_entry(
            "europe-graticule-2deg",
            "Europe 2° graticule lines",
            "Meridian and parallel line grid every 2 degrees over the Europe basemap extent; reusable as a subtle cartographic line layer.",
            "graticule-2deg-europe.geojson",
            ["LineString"],
            {"axis": {"type": "string"}, "value": {"type": "number"}},
            {
                "title": "Map Atlas generated graticule",
                "publisher": "Storytelling Map / Map Atlas",
                "url": "https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py",
                "accessedAt": ACCESSED_AT,
            },
            CURATED_LICENSE,
            ["graticule", "europe", "reusable"],
        ),
        raster_entry(
            "europe-bathymetry",
            "Europe bathymetry raster (ETOPO1, sqrt-depth ramp)",
            "Local georeferenced ocean-depth raster rendered from NOAA ETOPO1 1' cells; ocean only (land transparent), with a square-root depth ramp so shelf seas and Danish straits stay legible.",
            "bathymetry-europe.webp",
            list(BATHY_BOUNDS),
            [-5556, 0],
            "m",
            etopo_source,
            ETOPO_LICENSE,
            ["raster", "bathymetry", "europe", "tz"],
            ["1 arc-minute (~1.8 km) grid; display ramp is illustrative, not for navigation or engineering depth design."],
        ),
        geojson_entry(
            "europe-shallow-0-5m",
            "Europe 0–5 m shallow-water zones (derived from ETOPO1)",
            "Simplified polygons for cells with bathymetry in 0–5 m, derived from ETOPO1 1' cells (2' aggregation); used as the TZ shallow-water belt overlay.",
            "shallow-0-5m-europe.geojson",
            ["Polygon", "MultiPolygon"],
            {"zone": {"type": "string"}, "depthClass": {"type": "string"}},
            etopo_source,
            ETOPO_LICENSE,
            ["bathymetry", "shallow", "europe", "tz"],
            ["Derived from 2' cell union; approximate coastal outline suitable for thematic overview only."],
        ),
        raster_entry(
            "europe-heatflow",
            "Europe heat-flow surface (IHFC data, local IDW interpolation)",
            "Demonstrative land heat-flow surface interpolated locally from IHFC R2024 samples (q 20–160 mW/m²) with 32-neighbour inverse-distance weighting and Gaussian smoothing; transparent over sea.",
            "heatflow-europe.webp",
            list(HEATFLOW_BOUNDS),
            [20, 160],
            "mW/m²",
            ihfc_source,
            IHFC_LICENSE,
            ["raster", "geothermal", "europe", "heatflow"],
            ["Interpolation is illustrative and not the official IHFC heat-flow map; local values depend on sample density."],
        ),
        geojson_entry(
            "europe-geothermal-basins",
            "European geothermal basins (illustrative outlines)",
            "Simplified basin outlines for the geothermal pilot: Paris, Upper Rhine, North German–Polish, Netherlands, Molasse, Pannonian, Vienna and Po basins.",
            "geothermal-basins.geojson",
            ["Polygon", "MultiPolygon"],
            {
                "id": {"type": "string"},
                "name_zh": {"type": "string"},
                "name_en": {"type": "string"},
                "category": {"type": "string"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["geothermal", "basins", "europe", "illustrative"],
            ["Basin boundaries are simplified illustrative ellipses/polygons, not geological survey boundaries."],
        ),
        geojson_entry(
            "europe-geothermal-sites",
            "European geothermal project sites (indicative points)",
            "Publicly documented geothermal exploration, district-heating and field examples shown as categorical point symbols (public 3D, private/target 3D, deep field).",
            "geothermal-sites.geojson",
            ["Point"],
            {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "name_en": {"type": "string"},
                "category": {"type": "string"},
                "lon": {"type": "number"},
                "lat": {"type": "number"},
                "summary": {"type": "string"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["geothermal", "sites", "europe", "illustrative"],
            ["Points are approximate city/project reference locations compiled for method demonstration."],
        ),
        geojson_entry(
            "europe-geothermal-labels",
            "European geothermal callout and region labels",
            "Point label records for geothermal callout boxes with leader lines plus plain country labels.",
            "geothermal-labels.geojson",
            ["Point"],
            {
                "id": {"type": "string"},
                "text": {"type": "string"},
                "sub": {"type": "string"},
                "tone": {"type": "string"},
                "size": {"type": "string"},
                "leader": {"type": "boolean"},
                "label_lon": {"type": "number"},
                "label_lat": {"type": "number"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["labels", "geothermal", "europe", "illustrative"],
        ),
        geojson_entry(
            "europe-tz-projects",
            "Europe TZ project polygons (Denmark sites + illustrative extension candidates)",
            "Polygon areas for the Europe TZ pilot: Denmark TZ/CCS project sites (completed/planned, approximate shapes) and illustrative extension candidate zones across European shallow seas.",
            "tz-projects-europe.geojson",
            ["Polygon", "MultiPolygon"],
            {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "name_en": {"type": "string"},
                "country": {"type": "string"},
                "status": {"type": "string"},
                "status_label": {"type": "string"},
                "category": {"type": "string"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["tz", "ccs", "europe", "shallow-water", "illustrative"],
            ["Denmark polygons are approximate illustrative shapes; Europe extension zones are candidates only, not granted licences."],
        ),
        geojson_entry(
            "europe-tz-labels",
            "Europe TZ callout and region labels",
            "Labels for the Europe TZ map: Denmark cluster callout, candidate-zone callouts and plain country/sea labels.",
            "tz-labels-europe.geojson",
            ["Point"],
            {
                "id": {"type": "string"},
                "text": {"type": "string"},
                "sub": {"type": "string"},
                "tone": {"type": "string"},
                "size": {"type": "string"},
                "leader": {"type": "boolean"},
                "label_lon": {"type": "number"},
                "label_lat": {"type": "number"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["labels", "tz", "europe", "illustrative"],
        ),
        geojson_entry(
            "cee-basins",
            "CEE/Ukraine oil & gas basins (illustrative outlines)",
            "Simplified basin and foredeep polygons for the Central–Eastern Europe / Ukraine opportunity pilot.",
            "cee-basins.geojson",
            ["Polygon", "MultiPolygon"],
            {
                "id": {"type": "string"},
                "name_zh": {"type": "string"},
                "name_en": {"type": "string"},
                "category": {"type": "string"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["cee", "ukraine", "basins", "oil-gas", "illustrative"],
            ["Basin boundaries are simplified illustrative shapes, not official geological or licence boundaries."],
        ),
        geojson_entry(
            "cee-pipelines",
            "CEE–Ukraine trunk pipeline corridor (illustrative route)",
            "Simplified main Ukraine–Slovakia–Austria gas corridor and Hungary–Croatia branch drawn for the opportunity pilot.",
            "cee-pipelines.geojson",
            ["LineString", "MultiLineString"],
            {"id": {"type": "string"}, "name": {"type": "string"}, "category": {"type": "string"}},
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["cee", "ukraine", "pipelines", "illustrative"],
            ["Schematic corridor, not an engineering route or cadastral geometry."],
        ),
        geojson_entry(
            "cee-points",
            "CEE/Ukraine oil & gas fields, UGS and 3D exploration blocks (indicative points)",
            "Categorical point examples for main fields, underground gas storage and 3D exploration blocks in Central–Eastern Europe and Ukraine.",
            "cee-points.geojson",
            ["Point"],
            {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "category": {"type": "string"},
                "lon": {"type": "number"},
                "lat": {"type": "number"},
                "summary": {"type": "string"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["cee", "ukraine", "fields", "ugs", "3d", "illustrative"],
            ["Positions are indicative reference points for method demonstration, not asset-level locations."],
        ),
        geojson_entry(
            "cee-labels",
            "CEE/Ukraine callout and region labels",
            "Callout boxes with leader lines and plain country/sea labels for the CEE/Ukraine opportunity pilot.",
            "cee-labels.geojson",
            ["Point"],
            {
                "id": {"type": "string"},
                "text": {"type": "string"},
                "sub": {"type": "string"},
                "tone": {"type": "string"},
                "size": {"type": "string"},
                "leader": {"type": "boolean"},
                "label_lon": {"type": "number"},
                "label_lat": {"type": "number"},
            },
            CURATED_SOURCE,
            CURATED_LICENSE,
            ["labels", "cee", "ukraine", "illustrative"],
        ),
    ]


def stage_registry():
    import hashlib

    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    defs = registry_definitions()
    by_id = {entry["id"]: i for i, entry in enumerate(registry["datasets"])}
    for entry in defs:
        file_path = REPO_ROOT / entry["path"]
        if not file_path.exists():
            raise FileNotFoundError(f"dataset file missing, run preparation first: {entry['path']}")
        data = file_path.read_bytes()
        entry["sizeBytes"] = len(data)
        entry["checksum"] = {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()}
        if entry["id"] in by_id:
            registry["datasets"][by_id[entry["id"]]] = entry
        else:
            by_id[entry["id"]] = len(registry["datasets"])
            registry["datasets"].append(entry)
    registry_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[registry] updated {len(defs)} Europe datasets in {registry_path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "stages",
        nargs="+",
        help="any of: basemap, bathymetry, heatflow, vectors, registry, all",
    )
    args = ap.parse_args()
    stages = set(args.stages)
    if "all" in stages:
        stages = {"basemap", "bathymetry", "heatflow", "vectors", "registry"}
    if "basemap" in stages:
        stage_basemap()
    if "bathymetry" in stages:
        stage_bathymetry()
    if "heatflow" in stages:
        stage_heatflow()
    if "vectors" in stages:
        stage_vectors()
    if "registry" in stages:
        stage_registry()


if __name__ == "__main__":
    main()
