#!/usr/bin/env python3
"""Prepare compact final data layers for the global oil & gas / energy-transition map.

Sources (all public, no internal business files; raw downloads stay in the
gitignored `atlas-data/.cache/global-oil-gas/` cache):

* Oil & gas extraction areas: Global Energy Monitor — Global Oil & Gas
  Extraction Tracker (GOGET), March 2026 interim-map GeoJSON (CC BY 4.0):
  7,673 areas -> 7,454 active/development/inactive point records across 95
  countries (213 "not found" + 6 underground gas storage records excluded).
  Replaces the sparse OGIM licence-block / basin layers on this global map.
* TZ shallow water (0–5 m): NOAA ETOPO1 0.1° global subset assembled from four
  longitude tiles (public domain); rendered as a crisp 3,601×1,351 RGBA WebP
  mask (~21 KB) — no 0.6° aggregation or buffer expansion.
* Global geothermal projects: Global Energy Monitor — Global Geothermal Power
  Tracker, March 2026 interim-map GeoJSON (CC BY 4.0); 834 unit records
  aggregated to 483 project locations.
* Global CCUS facilities: CCUS Policy Hub 2026-Q2 public facilities JSON
  (data as of 2026-10-28; MIT code, records cite IEA CCUS Projects Database
  2026 + manual curation; Zenodo 10.5281/zenodo.21110615); merged by shared
  coordinate into 416 points; capacity rule cross-checked against the public
  summary `data/summary/facilities-distribution.json`.
* Basemap bathymetry/countries/graticule reuse existing world datasets.

Re-run stages independently:
    python atlas-data/scripts/prepare_global_oil_gas.py all
    python atlas-data/scripts/prepare_global_oil_gas.py vectors registry
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.io import netcdf_file

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_europe_atlas as pea  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "global-oil-gas"
CACHE_DIR = DATA_ROOT / ".cache" / "global-oil-gas"

GOGET_URL = "https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/interim_maps/goget_map_2026-03.geojson"
GEM_GEO_URL = "https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/interim_maps/ggpt_map_2026-03.geojson"
CCUS_URL = "https://liuh886.github.io/ccus-policy-hub/data/facilities.json"
CCUS_SUMMARY_URL = "https://liuh886.github.io/ccus-policy-hub/data/summary/facilities-distribution.json"
ETOPO_TILE_URL = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc?altitude%5B(-60):6:(75)%5D%5B({lon0}):6:({lon1})%5D"
TZ_SHALLOW_BOUNDS = [-180.05, -60.05, 180.05, 75.05]
TZ_SHALLOW_WIDTH = 3601
TZ_SHALLOW_HEIGHT = pea.mercator_pixel_centers(TZ_SHALLOW_BOUNDS, TZ_SHALLOW_WIDTH)[2]

ACCESSED_AT = "2026-12-21"

OIL_GAS_STATUS = {
    "operating": ("运营中", "Operating"),
    "development": ("发现 / 开发中", "Discovered / in development"),
    "inactive": ("停产 / 取消 / 废弃", "Mothballed / cancelled / abandoned"),
}
GEOTHERMAL_STATUS = {
    "operating": ("运营中", "Operating"),
    "development": ("在建 / 规划", "Construction / planned"),
    "inactive": ("暂停 / 取消 / 退役", "Paused / cancelled / retired"),
}
TECH_ZH = {
    "binary cycle": "双循环",
    "dry steam": "干蒸汽",
    "flash steam - single": "单级闪蒸",
    "flash steam - double": "双级闪蒸",
    "flash steam - triple": "三级闪蒸",
    "flash steam - unknown": "闪蒸（类型未细分）",
    "enhanced geothermal systems (EGS)": "增强型地热系统 (EGS)",
    "advanced geothermal systems (AGS)": "先进地热系统 (AGS)",
    "geopressured geothermal system (GGS)": "地压型地热系统 (GGS)",
}
CCUS_STATUS = {
    "active": ("运营 / 建设中", "Operating / under construction"),
    "planned": ("规划中", "Planned"),
    "inactive": ("已取消 / 退役 / 暂停", "Cancelled / retired / suspended"),
}
PRECISION = {
    "exact": ("精确位置", "Exact location"),
    "state": ("州 / 省级近似", "State / province-level approximation"),
    "country": ("国家级近似", "Country-level approximation"),
}
ACCURACY = {
    "exact": ("精确位置", "Exact"),
    "approximate": ("近似位置", "Approximate"),
    "country-level only": ("仅国家级定位", "Country-level only"),
}

GOGET_LICENSE = {
    "name": "CC BY 4.0",
    "url": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "Global Energy Monitor — Global Oil & Gas Extraction Tracker (March 2026), CC BY 4.0",
    "redistributable": True,
    "notes": "Each point represents an oil & gas extraction area; capacity is reported in million boe/y where available; 213 'not found' and 6 underground gas storage records excluded.",
}
GOGET_SOURCE = {
    "title": "Global Oil & Gas Extraction Tracker — interim map snapshot 2026-03",
    "publisher": "Global Energy Monitor",
    "url": "https://globalenergymonitor.org/projects/global-oil-gas-extraction-tracker/",
    "accessedAt": ACCESSED_AT,
}
ETOPO_LICENSE = {
    "name": "Public Domain (U.S. Government work)",
    "url": "https://www.ngdc.noaa.gov/mgg/global/global.html",
    "attribution": "NOAA National Centers for Environmental Information (ETOPO1)",
    "redistributable": True,
    "notes": "0.1° global subset assembled from four ERDDAP tiles; 0–5 m mask only for world-scale shallow-water overlay.",
}
ETOPO_SOURCE = {
    "title": "NOAA ETOPO1 0.1° relief subset — global 60°S–75°N (four longitude tiles)",
    "publisher": "NOAA National Centers for Environmental Information",
    "url": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180",
    "accessedAt": ACCESSED_AT,
}
GEM_LICENSE = {
    "name": "CC BY 4.0",
    "url": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "Global Energy Monitor — Global Geothermal Power Tracker (March 2026), CC BY 4.0",
    "redistributable": True,
    "notes": "Unit records aggregated to project locations; capacity is the sum of unit capacity (MW).",
}
GEM_SOURCE = {
    "title": "Global Geothermal Power Tracker — interim map snapshot 2026-03",
    "publisher": "Global Energy Monitor",
    "url": "https://globalenergymonitor.org/projects/global-geothermal-power-tracker/",
    "accessedAt": ACCESSED_AT,
}
CCUS_LICENSE = {
    "name": "CCUS Policy Hub public dataset (MIT code; records cite IEA CCUS Projects Database 2026 + manual curation)",
    "url": "https://github.com/liuh886/ccus-policy-hub/blob/main/LICENSE",
    "attribution": "CCUS Policy Hub — Liu, Zhihao (Zenodo 10.5281/zenodo.21110615); facility records: IEA CCUS Projects Database 2026 + manual curation",
    "redistributable": True,
    "notes": "Facility records from CCUS Policy Hub 2026-Q2 public dataset (data as of 2026-10-28); merged by shared map coordinate into representative points; coordinate precision varies (exact / state / country).",
}
CCUS_SOURCE = {
    "title": "CCUS Policy Hub — facility dataset 2026-Q2 (data as of 2026-10-28)",
    "publisher": "CCUS Policy Hub (Liu, Zhihao)",
    "url": "https://liuh886.github.io/ccus-policy-hub/data/facilities.json",
    "accessedAt": ACCESSED_AT,
}


def clean(value):
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text in {"", "N/A", "n/a", "None", "none", "null", "-"} else text


def write_fc(path: Path, features: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"[write] {path} ({len(features)} features, {path.stat().st_size/1024:.1f} KB)")


def stage_vectors():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    # ---- Oil & Gas Extraction Tracker (GEM GOGET 2026-03) -------------------
    goget_path = pea.download(GOGET_URL, CACHE_DIR / "goget_map_2026-03.geojson")
    goget = json.loads(goget_path.read_text(encoding="utf-8"))
    oil_feats = []
    excluded = Counter()
    for f in goget.get("features", []):
        p = f.get("properties") or {}
        st = p.get("status-display") or p.get("status") or ""
        if st == "operating":
            cat = "operating"
        elif st in ("in-development", "discovered", "exploration"):
            cat = "development"
        elif st in ("mothballed", "abandoned", "decommissioning", "cancelled"):
            cat = "inactive"
        else:
            excluded[st or "unknown"] += 1
            continue
        coords = (f.get("geometry") or {}).get("coordinates") or [p.get("Longitude"), p.get("Latitude")]
        if not coords or len(coords) < 2:
            excluded["no-coord"] += 1
            continue
        zh, en = OIL_GAS_STATUS[cat]
        acc_key = clean(p.get("location-accuracy"))
        acc_zh, acc_en = ACCURACY.get(acc_key, (acc_key, acc_key))
        cap = p.get("capacity-scaled") if isinstance(p.get("capacity-scaled"), (int, float)) else p.get("capacity")
        py_raw = p.get("prod-year-oil") or p.get("prod-year-gas") or ""
        if isinstance(py_raw, (int, float)) and py_raw:
            py_txt = str(int(py_raw))
        else:
            py_txt = clean(py_raw).replace(".0", "")
        oil_feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(float(coords[0]), 3), round(float(coords[1]), 3)]},
            "properties": {
                "name": clean(p.get("name")) or "Oil & gas area",
                "country": clean(p.get("country-area1")),
                "status": zh,
                "status_en": en,
                "category": cat,
                "capacity_mboe_y": round(float(cap), 1) if isinstance(cap, (int, float)) else 0,
                "operator": clean(p.get("operator")),
                "start_year": clean(p.get("start-year")),
                "prod_year": py_txt,
                "accuracy": acc_zh,
                "accuracy_en": acc_en,
            },
        })
    oil_feats.sort(key=lambda f: (f["properties"]["category"], -f["properties"]["capacity_mboe_y"]))
    write_fc(OUT_DIR / "oil-gas-extraction.geojson", oil_feats)
    oil_cats = Counter(f["properties"]["category"] for f in oil_feats)
    oil_countries = Counter(f["properties"]["country"] for f in oil_feats)
    print(f"[oil-gas] {len(oil_feats)} areas from {len(goget.get('features', []))} GOGET features, {dict(oil_cats)}, {len(oil_countries)} countries; excluded {dict(excluded)}")
    print("[oil-gas] South America/Africa sample: " + ", ".join(f"{k} {oil_countries[k]}" for k in ("Colombia", "Brazil", "Argentina", "Venezuela", "Nigeria", "Angola", "Algeria", "Libya", "Egypt") if k in oil_countries))

    # ---- TZ shallow water 0–5 m at 0.1° (ETOPO1 public domain) --------------
    tiles = []
    lon_ranges = [(-180, -90), (-90, 0), (0, 90), (90, 180)]
    for i, (lon0, lon1) in enumerate(lon_ranges):
        url = ETOPO_TILE_URL.format(lon0=lon0, lon1=lon1)
        tiles.append(pea.download(url, CACHE_DIR / f"etopo1-world-01deg-lon{i}.nc"))
    arrs = []
    lon_parts = []
    lat = None
    for i, tile in enumerate(tiles):
        nc = netcdf_file(str(tile), "r", mmap=False)
        tile_lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
        tile_lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
        alt = np.asarray(nc.variables["altitude"].data, dtype=np.float32)
        nc.close()
        if i == 0:
            lat = tile_lat
            lon_parts.append(tile_lon)
            arrs.append(alt)
        else:
            if not np.allclose(tile_lat, lat):
                raise ValueError(f"ETOPO tile {i} latitude grid mismatch")
            lon_parts.append(tile_lon[1:])
            arrs.append(alt[:, 1:])
    lon = np.concatenate(lon_parts)
    alt = np.concatenate(arrs, axis=1)
    src_mask = ((alt < 0) & (alt >= -5)).astype(np.float32) * 255.0
    # Image sources map texture rows linearly in the active projection plane, so
    # the equirectangular 0.1° mask is re-warped once per supported projection.
    bounds = pea.grid_edge_bounds(lat, lon)
    if any(abs(a - b) > 1e-6 for a, b in zip(bounds, TZ_SHALLOW_BOUNDS)):
        raise ValueError(f"shallow grid bounds mismatch: {bounds} vs {TZ_SHALLOW_BOUNDS}")
    base_raster = OUT_DIR / "tz-shallow-water.webp"
    for projection in pea.RASTER_PROJECTIONS:
        warped, (_, _, warped_h) = pea.resample_to_projection(
            src_mask, lat, lon, bounds, TZ_SHALLOW_WIDTH, projection, order=0
        )
        mask = np.where(warped >= 128.0, 255, 0).astype(np.uint8)
        h, w = mask.shape
        rgba = np.zeros((h, w, 4), dtype=np.uint8)
        rgba[..., 0] = 45
        rgba[..., 1] = 190
        rgba[..., 2] = 207
        rgba[..., 3] = mask
        dest_raster = pea.projection_raster_path(base_raster, projection)
        Image.fromarray(rgba, "RGBA").save(dest_raster, "WEBP", lossless=True, method=6)
        print(
            f"[write] {dest_raster} ({int((src_mask > 0).sum())} shallow cells on "
            f"{len(lon)}x{len(lat)} 0.1° grid -> {w}x{h} {projection}, "
            f"{dest_raster.stat().st_size/1024:.1f} KB)"
        )

    # ---- GEM Global Geothermal Power Tracker (aggregate units -> projects) --
    gem_path = pea.download(GEM_GEO_URL, CACHE_DIR / "ggpt_map_2026-03.geojson")
    gem = json.loads(gem_path.read_text(encoding="utf-8"))
    locs = defaultdict(list)
    for f in gem.get("features", []):
        p = f.get("properties") or {}
        key = p.get("project-id") or p.get("name") or f.get("id")
        locs[str(key)].append(f)
    geo_feats = []
    for key, units in locs.items():
        points = []
        for u in units:
            c = (u.get("geometry") or {}).get("coordinates")
            if isinstance(c, list) and len(c) >= 2:
                points.append((float(c[0]), float(c[1])))
        if not points:
            continue
        lng = sum(p[0] for p in points) / len(points)
        lat = sum(p[1] for p in points) / len(points)
        props = [u.get("properties") or {} for u in units]
        statuses = {clean(p.get("status")) for p in props}
        if "operating" in statuses:
            cat = "operating"
        elif statuses & {"construction", "pre-construction", "announced"}:
            cat = "development"
        else:
            cat = "inactive"
        zh, en = GEOTHERMAL_STATUS[cat]
        name_counts = Counter(clean(p.get("name")) for p in props if clean(p.get("name")))
        name = name_counts.most_common(1)[0][0] if name_counts else f"Geothermal project {key}"
        country_counts = Counter(clean(p.get("country-area1")) for p in props if clean(p.get("country-area1")))
        country = country_counts.most_common(1)[0][0] if country_counts else ""
        tech_counts = Counter(
            clean(p.get("tech-type")) for p in props
            if clean(p.get("tech-type")) and clean(p.get("tech-type")) != "unknown type"
        )
        tech = tech_counts.most_common(1)[0][0] if tech_counts else ""
        operators = [clean(p.get("operator")) for p in props if clean(p.get("operator"))]
        years = []
        for p in props:
            y = clean(p.get("start-year"))
            if y.isdigit():
                years.append(int(y))
        cap = sum(float(p.get("capacity-scaled") or p.get("capacity") or 0) for p in props)
        geo_feats.append({
            "type": "Feature",
            "id": f"geo-{key}",
            "geometry": {"type": "Point", "coordinates": [round(lng, 4), round(lat, 4)]},
            "properties": {
                "id": key,
                "name": name,
                "country": country,
                "status": zh,
                "status_en": en,
                "category": cat,
                "capacity_mw": round(cap, 1),
                "units": len(units),
                "technology": TECH_ZH.get(tech, tech),
                "technology_en": tech,
                "operator": operators[0] if operators else "",
                "start_year": str(min(years)) if years else "",
            },
        })
    geo_feats.sort(key=lambda f: (f["properties"]["category"], f["properties"]["name"]))
    write_fc(OUT_DIR / "world-geothermal-projects.geojson", geo_feats)
    cats = Counter(f["properties"]["category"] for f in geo_feats)
    print(f"[geothermal] {len(geo_feats)} project locations from {len(gem.get('features', []))} units, {dict(cats)}")

    # ---- CCUS Policy Hub facilities (merge by shared coordinate) -------------
    ccus_path = pea.download(CCUS_URL, CACHE_DIR / "ccus-facilities.json")
    ccus = json.loads(ccus_path.read_text(encoding="utf-8"))
    records = ccus.get("records", [])
    groups = defaultdict(list)
    for r in records:
        try:
            lng, lat = round(float(r["lng"]), 4), round(float(r["lat"]), 4)
        except (KeyError, TypeError, ValueError):
            continue
        groups[(lng, lat)].append(r)

    STATUS_RANK = {
        "Operational": 0, "Under construction": 1, "Planned": 2,
        "Suspended": 3, "Decommissioned": 4, "Cancelled": 5,
    }
    PREC_RANK = {"exact": 0, "state": 1, "country": 2}

    def rec_capacity(r):
        """Match CCUS Policy Hub summary methodology (facilities-distribution.json)."""
        est = r.get("estimated_capacity")
        if isinstance(est, (int, float)) and est > 0:
            return float(est)
        bounds = []
        for key in ("announced_capacity_min", "announced_capacity_max"):
            val = r.get(key)
            if isinstance(val, (int, float)):
                bounds.append(float(val))
        if len(bounds) == 2:
            return (bounds[0] + bounds[1]) / 2.0
        if len(bounds) == 1:
            return bounds[0]
        return 0.0

    ccus_feats = []
    for idx, ((lng, lat), items) in enumerate(sorted(groups.items()), start=1):
        statuses = {clean(r.get("status")) for r in items}
        if statuses & {"Operational", "Under construction"}:
            cat = "active"
        elif "Planned" in statuses:
            cat = "planned"
        else:
            cat = "inactive"
        zh, en = CCUS_STATUS[cat]
        ordered = sorted(items, key=lambda r: (STATUS_RANK.get(clean(r.get("status")), 9), -rec_capacity(r), str(r.get("id"))))
        rep = ordered[0]
        i18n = rep.get("i18n") or {}
        name = clean((i18n.get("en") or {}).get("name")) or clean((i18n.get("zh") or {}).get("name")) or f"CCUS project {rep.get('id')}"
        precisions = [clean(r.get("precision")) for r in items if clean(r.get("precision")) in PREC_RANK]
        best_prec = sorted(set(precisions), key=lambda p: PREC_RANK[p])[0] if precisions else "country"
        prec_zh, prec_en = PRECISION[best_prec]
        caps = [rec_capacity(r) for r in items]
        ccus_feats.append({
            "type": "Feature",
            "id": f"ccus-{idx:03d}",
            "geometry": {"type": "Point", "coordinates": [lng, lat]},
            "properties": {
                "id": f"ccus-{idx:03d}",
                "name": name,
                "country": clean(rep.get("country")),
                "status": zh,
                "status_en": en,
                "category": cat,
                "project_count": len(items),
                "capacity_mtpa": round(sum(caps), 1),
                "precision_code": best_prec,
                "precision": prec_zh,
                "precision_en": prec_en,
                "representative_status": clean(rep.get("status")),
            },
        })
    ccus_feats.sort(key=lambda f: (f["properties"]["category"], -f["properties"]["project_count"]))
    write_fc(OUT_DIR / "world-ccus-facilities.geojson", ccus_feats)
    cats = Counter(f["properties"]["category"] for f in ccus_feats)
    print(f"[ccus] {len(ccus_feats)} merged points from {len(records)} records, {dict(cats)}")

    # Cross-check totals against the public CCUS Policy Hub summary distribution.
    try:
        summary_path = pea.download(CCUS_SUMMARY_URL, CACHE_DIR / "ccus-facilities-distribution.json")
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        g = summary.get("global") or {}
        total_cap = round(sum(f["properties"]["capacity_mtpa"] for f in ccus_feats), 1)
        inactive_statuses = summary.get("methodology", {}).get("inactive_statuses") or []
        inactive_cap = sum((v.get("capacity_mtpa") or 0) for k, v in (g.get("by_status") or {}).items() if k in inactive_statuses)
        summary_cap = round(float(g.get("pipeline_capacity_mtpa", 0)) + inactive_cap, 1)
        print(f"[ccus-summary] records {len(records)} vs summary {g.get('total_records')}; point capacity {total_cap} vs summary {summary_cap} Mtpa")
        if g.get("total_records") not in (None, len(records)):
            print("[ccus-summary] WARNING: record count differs from CCUS Policy Hub summary snapshot")
    except Exception as exc:
        print(f"[ccus-summary] skipped cross-check: {exc}")

    # Remove obsolete OGIM outputs from earlier iteration if present.
    for old in ("oil-gas-blocks.geojson", "oil-gas-basins.geojson"):
        old_path = OUT_DIR / old
        if old_path.exists():
            old_path.unlink()
            print(f"[cleanup] removed obsolete layer {old}")


def geojson_entry(did, title, description, path, geometry_types, fields, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "geojson",
        "path": f"atlas-data/datasets/global-oil-gas/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": geometry_types,
        "fields": fields,
        "source": source,
        "license": license_obj,
        "version": "2026-12-21",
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
        "path": f"atlas-data/datasets/global-oil-gas/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": [],
        "bounds": bounds,
        "valueRange": value_range,
        "unit": unit,
        "source": source,
        "license": license_obj,
        "version": "2026-12-21",
        "tags": tags,
    }
    if caveats:
        entry["caveats"] = caveats
    if str(path).endswith(".webp"):
        entry["projectionVariants"] = pea.projection_variant_paths(entry["path"])
    return entry


def registry_definitions():
    return [
        geojson_entry(
            "world-oil-gas-extraction",
            "Global oil & gas extraction areas (GEM GOGET 2026-03)",
            "7,454 oil and gas extraction areas from Global Energy Monitor's Global Oil & Gas Extraction Tracker (March 2026) across 94 countries, classified operating / discovered-in development / mothballed-cancelled-abandoned; global coverage includes Colombia, Brazil, Argentina, Nigeria, Angola, Algeria, Libya and Egypt.",
            "oil-gas-extraction.geojson", ["Point"],
            {
                "name": {"type": "string"}, "country": {"type": "string"},
                "status": {"type": "string"}, "status_en": {"type": "string"}, "category": {"type": "string"},
                "capacity_mboe_y": {"type": "number", "unit": "million boe/y"},
                "operator": {"type": "string"}, "start_year": {"type": "string"}, "prod_year": {"type": "string"},
                "accuracy": {"type": "string"}, "accuracy_en": {"type": "string"},
            },
            GOGET_SOURCE, GOGET_LICENSE, ["global", "oil-gas", "extraction", "fields", "symbols", "reusable", "showcase"],
            ["One point per extraction area; 213 'not found' and 6 underground gas storage records excluded; capacity is reported production in million boe/y where available; point accuracy varies (exact / approximate / country-level)."],
        ),
        raster_entry(
            "world-tz-shallow-water",
            "Global TZ shallow water 0–5 m (ETOPO1 0.1°, Web Mercator rows, RGBA mask)",
            f"Crisp 0.1° global shallow-water mask (water depth 0–5 m) rendered from NOAA ETOPO1 at {TZ_SHALLOW_WIDTH:,}×{TZ_SHALLOW_HEIGHT:,} pixels (pre-warped to Web Mercator row spacing for coastline alignment) as a transparent RGBA WebP; replaces the coarse 0.6° rounded shallow belt for accurate TZ shallow-water display.",
            "tz-shallow-water.webp", TZ_SHALLOW_BOUNDS, [0, 1], "mask",
            ETOPO_SOURCE, ETOPO_LICENSE, ["global", "tz", "shallow", "bathymetry", "raster", "reusable", "showcase"],
            ["0.1° (~11 km at equator) raster mask of ETOPO1 cells with -5 m ≤ elevation < 0, re-warped to Web Mercator rows; crisp coastal shallow-water belt, no buffer inflation; overview only, not for navigation."],
        ),
        geojson_entry(
            "world-geothermal-projects",
            "Global geothermal power projects (GEM GGPT 2026-03, project aggregation)",
            "Project-location points aggregated from Global Energy Monitor's Global Geothermal Power Tracker (March 2026) unit records: 483 project locations with summed capacity (MW), status category, dominant technology and operator.",
            "world-geothermal-projects.geojson", ["Point"],
            {
                "id": {"type": "string"}, "name": {"type": "string"}, "country": {"type": "string"},
                "status": {"type": "string"}, "status_en": {"type": "string"}, "category": {"type": "string"},
                "capacity_mw": {"type": "number", "unit": "MW"}, "units": {"type": "number"},
                "technology": {"type": "string"}, "technology_en": {"type": "string"},
                "operator": {"type": "string"}, "start_year": {"type": "string"},
            },
            GEM_SOURCE, GEM_LICENSE, ["global", "geothermal", "power", "symbols", "reusable", "showcase"],
            ["Unit records aggregated to project locations (mean coordinates where units differ); capacity is the sum of unit capacity (MW); status categories collapse operating / construction-planned / paused-cancelled-retired."],
        ),
        geojson_entry(
            "world-ccus-facilities",
            "Global CCUS facilities (CCUS Policy Hub 2026-Q2, merged by coordinate)",
            "Representative CCUS project points merged from 1,110 CCUS Policy Hub facility records by shared coordinate (416 points), carrying status category, merged project count, summed estimated capacity (Mtpa) and best available coordinate precision.",
            "world-ccus-facilities.geojson", ["Point"],
            {
                "id": {"type": "string"}, "name": {"type": "string"}, "country": {"type": "string"},
                "status": {"type": "string"}, "status_en": {"type": "string"}, "category": {"type": "string"},
                "project_count": {"type": "number"}, "capacity_mtpa": {"type": "number", "unit": "Mtpa"},
                "precision_code": {"type": "string"}, "precision": {"type": "string"}, "precision_en": {"type": "string"},
                "representative_status": {"type": "string"},
            },
            CCUS_SOURCE, CCUS_LICENSE, ["global", "ccus", "ccs", "symbols", "reusable", "showcase"],
            ["Records merged by shared coordinate; many are state/country approximations, not exact locations; capacity sums may overlap; data as of 2026-10-28 (CCUS Policy Hub 2026-Q2, IEA CCUS Projects Database 2026 + manual curation)."],
        ),
    ]


def stage_registry():
    import hashlib

    obsolete = {"global-oil-gas-blocks", "global-oil-gas-basins"}
    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    registry["datasets"] = [d for d in registry["datasets"] if d["id"] not in obsolete]
    defs = registry_definitions()
    by_id = {entry["id"]: i for i, entry in enumerate(registry["datasets"])}
    for entry in defs:
        file_path = REPO_ROOT / entry["path"]
        if not file_path.exists():
            raise FileNotFoundError(f"dataset file missing, run vectors first: {entry['path']}")
        data = file_path.read_bytes()
        entry["sizeBytes"] = len(data)
        entry["checksum"] = {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()}
        if entry["id"] in by_id:
            registry["datasets"][by_id[entry["id"]]] = entry
        else:
            by_id[entry["id"]] = len(registry["datasets"])
            registry["datasets"].append(entry)
    registry_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[registry] updated {len(defs)} global-oil-gas datasets (total {len(registry['datasets'])}); removed {len(obsolete)} OGIM entries")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("stages", nargs="+", help="any of: vectors, registry, all")
    args = ap.parse_args()
    stages = set(args.stages)
    if "all" in stages:
        stages = {"vectors", "registry"}
    if "vectors" in stages:
        stage_vectors()
    if "registry" in stages:
        stage_registry()


if __name__ == "__main__":
    main()
