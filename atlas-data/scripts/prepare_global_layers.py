#!/usr/bin/env python3
"""Prepare compact global thematic layers for the global oil & gas map.

Layers (all public data; raw downloads stay in gitignored
`atlas-data/.cache/global-layers/`):

* Night lights raster: NASA Earth at Night 2012 (public domain), processed to
  transparent RGBA glow + pre-warped projection variants.
* Carbon emission intensity polygons: Our World in Data CO2 dataset (CC BY 4.0,
  Global Carbon Budget) latest `co2_per_gdp` (2022) joined to Natural Earth
  1:50m country polygons.
* Carbon trade flows (illustrative net-transfer pairing): OWID/GCP 2024 net
  emissions embodied in trade (`trade_co2`, consumption minus territorial CO2);
  net exporters and importers are paired by minimum geographic distance and
  drawn as curved arcs. This is a transparent stylisation of net transfers, not
  a bilateral MRIO flow table.

Run:
    python atlas-data/scripts/prepare_global_layers.py all
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.geometry import mapping

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_europe_atlas as pea  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "global-layers"
CACHE_DIR = DATA_ROOT / ".cache" / "global-layers"
WORLD_FEATURES_PATH = DATA_ROOT / "datasets" / "europe" / "countries-50m-world.geojson"

OWID_URL = "https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv"
NASA_NIGHT_URL = (
    "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/"
    "imagerecords/79000/79765/dnb_land_ocean_ice.2012.3600x1800.jpg"
)
ACCESSED_AT = "2026-12-21"

NIGHT_BOUNDS = [-180.0, -85.0, 180.0, 85.0]
NIGHT_WIDTH = 2400

OWID_SOURCE = {
    "title": "Our World in Data — CO2 and Greenhouse Gas Emissions (Global Carbon Budget)",
    "publisher": "Our World in Data / Global Carbon Project",
    "url": OWID_URL,
    "accessedAt": ACCESSED_AT,
}
OWID_LICENSE = {
    "name": "CC BY 4.0",
    "url": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "Our World in Data — CO2 and Greenhouse Gas Emissions (Global Carbon Budget); Natural Earth for country geometry",
    "redistributable": True,
    "notes": "CO2 intensity and trade data derived from the public OWID CO2 dataset (Global Carbon Budget); Natural Earth 1:50m country geometry is public domain.",
}
NIGHT_SOURCE = {
    "title": "NASA Earth Observatory — Earth at Night 2012 (Black Marble / Suomi NPP VIIRS)",
    "publisher": "NASA Earth Observatory",
    "url": "https://visibleearth.nasa.gov/images/79765/earth-at-night",
    "accessedAt": ACCESSED_AT,
}
NIGHT_LICENSE = {
    "name": "Public Domain (NASA)",
    "url": "https://www.nasa.gov/nasa-brand-center/images-and-media/",
    "attribution": "NASA Earth Observatory — Earth at Night 2012 (Suomi NPP VIIRS)",
    "redistributable": True,
    "notes": "NASA Earth at Night 2012 global composite; converted to a warm transparent RGBA glow raster for offline display.",
}
NE_LICENSE = {
    "name": "Public Domain",
    "url": "https://www.naturalearthdata.com/about/terms-of-use/",
    "attribution": "Made with Natural Earth",
    "redistributable": True,
}

COUNTRY_ISO_ALIASES = {
    "TWN": {"zh": "台湾", "en": "Taiwan"},
}


def load_world_features():
    return json.loads(WORLD_FEATURES_PATH.read_text(encoding="utf-8"))["features"]


def country_name_zh(iso, fallback):
    alias = COUNTRY_ISO_ALIASES.get(iso)
    return alias["zh"] if alias else fallback


def load_owid():
    csv_path = pea.download(OWID_URL, CACHE_DIR / "owid-co2-data.csv")
    by_iso = defaultdict(dict)
    names = {}
    with open(csv_path, encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            iso = (row.get("iso_code") or "").strip()
            if not iso or iso.startswith("OWID"):
                continue
            year_raw = (row.get("year") or "").strip()
            if not year_raw.isdigit():
                continue
            year = int(year_raw)
            names[iso] = row.get("country") or iso
            by_iso[iso][year] = row
    return by_iso, names


def as_float(row, key):
    if not row:
        return None
    raw = (row.get(key) or "").strip()
    if not raw:
        return None
    try:
        val = float(raw)
    except ValueError:
        return None
    return val if math.isfinite(val) else None


def latest_metric(by_iso, iso, key, max_year=2024, min_year=1990):
    years = by_iso.get(iso)
    if not years:
        return None, None
    for year in range(max_year, min_year - 1, -1):
        if year in years:
            val = as_float(years[year], key)
            if val is not None:
                return val, year
    return None, None


# --------------------------------------------------------------------------
# stage: night lights
# --------------------------------------------------------------------------
def night_lights_rgba():
    src = pea.download(NASA_NIGHT_URL, CACHE_DIR / "nasa-earth-at-night-2012.jpg")
    rgb = np.asarray(Image.open(src).convert("RGB"), dtype=np.float32) / 255.0
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    lum_alpha = np.clip((lum - 0.09) / 0.50, 0.0, 1.0) ** 0.9
    warm = np.clip((r - b + 0.04) / 0.16, 0.0, 1.0)
    core = np.clip((lum - 0.72) / 0.22, 0.0, 1.0)
    alpha = np.clip(lum_alpha * np.maximum(warm, core), 0.0, 1.0)
    # warm gold core, amber edges, vivid over dark basemaps
    out_r = np.full_like(lum, 255.0)
    out_g = np.clip(188.0 + 62.0 * np.sqrt(np.clip(lum, 0, 1)), 0, 255)
    out_b = np.clip(92.0 + 128.0 * np.clip(lum, 0, 1), 0, 255)
    rgba = np.dstack([out_r, out_g, out_b, alpha * 255.0]).astype(np.uint8)
    return rgba


def stage_night_lights():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    rgba_north = night_lights_rgba()
    h, w, _ = rgba_north.shape
    lat = 90.0 - (np.arange(h, dtype=np.float64) + 0.5) * (180.0 / h)
    lon = -180.0 + (np.arange(w, dtype=np.float64) + 0.5) * (360.0 / w)
    rgba_south = rgba_north[::-1, :, :]
    base = OUT_DIR / "night-lights.webp"
    for projection in pea.RASTER_PROJECTIONS:
        target = pea.projection_raster_path(base, projection)
        channels = []
        for c in range(4):
            warped, _ = pea.resample_to_projection(
                rgba_south[:, :, c].astype(np.float32),
                lat,
                lon,
                NIGHT_BOUNDS,
                NIGHT_WIDTH,
                projection,
                order=1,
            )
            channels.append(warped)
        out = np.dstack(channels)
        out[..., 3] = np.clip(out[..., 3], 0, 255)
        out[..., :3] = np.clip(out[..., :3], 0, 255)
        img = Image.fromarray(out.astype(np.uint8), mode="RGBA")
        img.save(target, quality=84, method=6)
        print(
            f"[write] {target} ({img.size[0]}x{img.size[1]} {projection}, "
            f"{target.stat().st_size/1024:.1f} KB)"
        )


# --------------------------------------------------------------------------
# stage: carbon intensity polygons
# --------------------------------------------------------------------------
def stage_carbon_intensity():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    by_iso, _ = load_owid()
    features = load_world_features()
    enriched = []
    matched = 0
    with_intensity = 0
    for feature in features:
        props = feature.get("properties") or {}
        iso = (props.get("iso_a3") or "").strip()
        out_props = dict(props)
        zh = country_name_zh(iso, props.get("name_zh") or props.get("name") or iso)
        out_props["country"] = zh
        out_props["country_en"] = props.get("name") or iso
        out_props["iso_a3"] = iso
        intensity, year_intensity = latest_metric(by_iso, iso, "co2_per_gdp", 2024)
        per_capita, year_pc = latest_metric(by_iso, iso, "co2_per_capita", 2024)
        total, year_total = latest_metric(by_iso, iso, "co2", 2024)
        trade, year_trade = latest_metric(by_iso, iso, "trade_co2", 2024)
        if iso in by_iso:
            matched += 1
        if intensity is not None:
            with_intensity += 1
            out_props["co2_per_gdp"] = round(intensity, 4)
            out_props["year_intensity"] = year_intensity
        if per_capita is not None:
            out_props["co2_per_capita"] = round(per_capita, 3)
        if total is not None:
            out_props["co2_mt"] = round(total, 2)
        if trade is not None:
            out_props["trade_co2_mt"] = round(trade, 2)
            out_props["year_trade"] = year_trade
        enriched.append(
            {
                "type": "Feature",
                "id": feature.get("id") or iso or None,
                "geometry": feature["geometry"],
                "properties": out_props,
            }
        )
    target = OUT_DIR / "world-carbon-intensity.geojson"
    pea.write_geojson(target, enriched)
    print(f"[carbon-intensity] {with_intensity}/{len(enriched)} countries with co2_per_gdp (matched OWID {matched})")


# --------------------------------------------------------------------------
# stage: carbon trade flows (net-transfer pairing)
# --------------------------------------------------------------------------
def haversine_km(a, b):
    lon1, lat1 = map(math.radians, a)
    lon2, lat2 = map(math.radians, b)
    dlon = lon2 - lon1
    dlat = lat2 - lat1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371.0 * 2 * math.asin(min(1.0, math.sqrt(h)))


def country_anchors():
    anchors = {}
    for feature in load_world_features():
        props = feature.get("properties") or {}
        iso = (props.get("iso_a3") or "").strip()
        geom = feature.get("geometry")
        if not iso or not geom:
            continue
        try:
            shp = shape(geom)
            if shp.is_empty:
                continue
            if shp.geom_type == "MultiPolygon":
                poly = max(shp.geoms, key=lambda g: g.area)
            else:
                poly = shp
            pt = poly.representative_point()
            anchors[iso] = {
                "iso": iso,
                "lon": float(pt.x),
                "lat": float(pt.y),
                "zh": country_name_zh(iso, props.get("name_zh") or props.get("name") or iso),
                "en": props.get("name") or iso,
            }
        except Exception:
            continue
    return anchors


def arc_geometry(a, b, points=28, bow=0.12):
    x1, y1 = a["lon"], a["lat"]
    x2, y2 = b["lon"], b["lat"]
    if x2 - x1 > 180:
        x2 -= 360
    elif x1 - x2 > 180:
        x2 += 360
    dx, dy = x2 - x1, y2 - y1
    dist = math.hypot(dx, dy) or 0.001
    nx, ny = -dy / dist, dx / dist
    mx, my = (x1 + x2) / 2 + nx * bow * dist, (y1 + y2) / 2 + ny * bow * dist
    coords = []
    for k in range(points):
        t = k / (points - 1)
        u = 1 - t
        coords.append((u * u * x1 + 2 * u * t * mx + t * t * x2, u * u * y1 + 2 * u * t * my + t * t * y2))
    # Split at the antimeridian so each segment stays inside one world copy.
    segments = []
    current = []
    for x, y in coords:
        wrapped = ((x + 180.0) % 360.0) - 180.0
        if current and abs(wrapped - current[-1][0]) > 180:
            segments.append(current)
            current = []
        current.append((wrapped, y))
    if current:
        segments.append(current)
    segments = [seg for seg in segments if len(seg) >= 2]
    if len(segments) == 1:
        return LineString(segments[0])
    return MultiLineString(segments)


def flow_class(mt):
    if mt >= 150:
        return "f4"
    if mt >= 75:
        return "f3"
    if mt >= 25:
        return "f2"
    return "f1"


def stage_carbon_flows():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    by_iso, owid_names = load_owid()
    anchors = country_anchors()
    balances = []
    for iso, anchor in anchors.items():
        trade, year = latest_metric(by_iso, iso, "trade_co2", 2024)
        if trade is None or year is None or year < 2020:
            continue
        if abs(trade) < 1.0:
            continue
        balances.append({**anchor, "trade": trade, "year": year})
    exporters = [
        {**row, "remain": -row["trade"]}
        for row in sorted(balances, key=lambda r: r["trade"])
        if row["trade"] < 0
    ]
    importers = [
        {**row, "remain": row["trade"]}
        for row in sorted(balances, key=lambda r: -r["trade"])
        if row["trade"] > 0
    ]
    pairs = []
    for i, ex in enumerate(exporters):
        for j, im in enumerate(importers):
            pairs.append((haversine_km((ex["lon"], ex["lat"]), (im["lon"], im["lat"])), i, j))
    pairs.sort(key=lambda item: item[0])
    flows = []
    for dist, i, j in pairs:
        ex, im = exporters[i], importers[j]
        if ex["remain"] <= 0.01 or im["remain"] <= 0.01:
            continue
        amount = min(ex["remain"], im["remain"])
        ex["remain"] -= amount
        im["remain"] -= amount
        if amount >= 1.0:
            flows.append((amount, ex, im, dist))
    flows.sort(key=lambda item: -item[0])
    top = flows[:36]
    features = []
    for index, (amount, ex, im, dist) in enumerate(top):
        geom = arc_geometry(ex, im)
        props = {
            "id": f"flow-{index + 1:02d}",
            "from": ex["zh"],
            "from_en": ex["en"],
            "from_iso": ex["iso"],
            "to": im["zh"],
            "to_en": im["en"],
            "to_iso": im["iso"],
            "flow_mt": round(float(amount), 1),
            "flow_class": flow_class(amount),
            "year": 2024,
            "method": "net-transfer distance pairing (illustrative)",
        }
        features.append({"type": "Feature", "id": props["id"], "geometry": mapping(geom), "properties": props})
    target = OUT_DIR / "world-carbon-trade-flows.geojson"
    pea.write_geojson(target, features)
    print(f"[carbon-flows] {len(flows)} paired corridors, top {len(features)} drawn; top 10:")
    for amount, ex, im, dist in top[:10]:
        print(f"   {ex['en']} -> {im['en']}: {amount:.1f} Mt ({dist:.0f} km)")
    remaining_export = sum(ex["remain"] for ex in exporters)
    remaining_import = sum(im["remain"] for im in importers)
    print(f"   unmatched residual export {remaining_export:.1f} Mt / import {remaining_import:.1f} Mt")


# --------------------------------------------------------------------------
# registry
# --------------------------------------------------------------------------
def geojson_entry(did, title, description, path, geometry_types, fields, source, license_obj, tags, caveats=None):
    return {
        "id": did,
        "title": title,
        "description": description,
        "format": "geojson",
        "path": f"atlas-data/datasets/global-layers/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": geometry_types,
        "fields": fields,
        "source": source,
        "license": license_obj,
        "version": "2026-12-21",
        "tags": tags,
        **({"caveats": caveats} if caveats else {}),
    }


def raster_entry(did, title, description, path, bounds, value_range, unit, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "raster",
        "path": f"atlas-data/datasets/global-layers/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": [],
        "bounds": bounds,
        "valueRange": value_range,
        "unit": unit,
        "source": source,
        "license": license_obj,
        "version": "2026-12-21",
        "tags": tags,
        "projectionVariants": pea.projection_variant_paths(f"atlas-data/datasets/global-layers/{path}"),
    }
    if caveats:
        entry["caveats"] = caveats
    return entry


def registry_definitions():
    return [
        raster_entry(
            "world-night-lights",
            "Global night lights glow (NASA Earth at Night 2012, RGBA raster)",
            "NASA Earth at Night 2012 global composite converted to a warm transparent glow raster and pre-warped to Mercator, Equirectangular and Equal-area rows with pixel-edge bounds [-180,-85,180,85]; default off in the global energy map.",
            "night-lights.webp",
            NIGHT_BOUNDS,
            [0, 1],
            "intensity",
            NIGHT_SOURCE,
            NIGHT_LICENSE,
            ["global", "night-lights", "raster", "reusable", "showcase"],
            ["2012 NASA Earth at Night composite (not real-time); alpha/luminance processed for display; overview only."],
        ),
        geojson_entry(
            "world-carbon-intensity",
            "Global carbon emission intensity by country (OWID / Global Carbon Budget, 2022)",
            "Natural Earth 1:50m country polygons joined to OWID CO2 intensity (`co2_per_gdp`, kg CO2 per international-$ PPP, latest 2022), plus per-capita and total CO2 for tooltips; Taiwan included with a short Chinese label.",
            "world-carbon-intensity.geojson",
            ["Polygon", "MultiPolygon"],
            {
                "country": {"type": "string"}, "country_en": {"type": "string"}, "iso_a3": {"type": "string"},
                "co2_per_gdp": {"type": "number", "unit": "kg CO2/international-$"},
                "year_intensity": {"type": "number"},
                "co2_per_capita": {"type": "number", "unit": "t CO2/person"},
                "co2_mt": {"type": "number", "unit": "Mt CO2"},
                "trade_co2_mt": {"type": "number", "unit": "Mt CO2"},
            },
            OWID_SOURCE,
            OWID_LICENSE,
            ["global", "carbon", "emissions", "intensity", "choropleth", "reusable", "showcase"],
            ["co2_per_gdp is the latest OWID value (2022) and is based on production emissions and GDP PPP; no-data countries/territories are shaded separately; display only."],
        ),
        geojson_entry(
            "world-carbon-trade-flows",
            "Global carbon trade flows — net-transfer pairing (OWID / GCP, 2024, illustrative)",
            "Directed arcs pairing net exporters and net importers of CO2 embodied in trade: OWID/GCP 2024 trade_co2 balances are paired by minimum geographic distance and top corridors are drawn as curved lines (split at the antimeridian). Illustrative net-transfer stylisation, not a bilateral MRIO table.",
            "world-carbon-trade-flows.geojson",
            ["LineString", "MultiLineString"],
            {
                "from": {"type": "string"}, "from_en": {"type": "string"}, "from_iso": {"type": "string"},
                "to": {"type": "string"}, "to_en": {"type": "string"}, "to_iso": {"type": "string"},
                "flow_mt": {"type": "number", "unit": "Mt CO2"},
                "flow_class": {"type": "string"}, "year": {"type": "number"}, "method": {"type": "string"},
            },
            OWID_SOURCE,
            OWID_LICENSE,
            ["global", "carbon", "trade", "flows", "lines", "reusable", "showcase"],
            ["Arcs are illustrative pairings derived from net trade balances and minimum distance, NOT observed bilateral trade or a full MRIO result; residual/bilateral uncertainty is significant; display only."],
        ),
    ]


def stage_registry():
    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    defs = registry_definitions()
    by_id = {d["id"]: i for i, d in enumerate(registry.get("datasets", []))}
    for entry in defs:
        file_path = REPO_ROOT / entry["path"]
        if not file_path.exists():
            raise FileNotFoundError(f"dataset missing, run vectors first: {entry['path']}")
        data = file_path.read_bytes()
        entry["sizeBytes"] = len(data)
        entry["checksum"] = {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()}
        if entry["id"] in by_id:
            registry["datasets"][by_id[entry["id"]]] = entry
        else:
            by_id[entry["id"]] = len(registry["datasets"])
            registry["datasets"].append(entry)
    registry_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[registry] updated {len(defs)} global layered datasets (total {len(registry['datasets'])} datasets)")


if __name__ == "__main__":
    stage_night_lights()
    stage_carbon_intensity()
    stage_carbon_flows()
    stage_registry()
