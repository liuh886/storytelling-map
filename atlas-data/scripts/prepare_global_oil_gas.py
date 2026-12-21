#!/usr/bin/env python3
"""Prepare compact final data layers for the global oil & gas / energy-transition map.

Sources
-------
* Oil & gas license blocks and basins: local OGIM v2.5.1 GeoPackage
  (`D:/map_source/OGIM_v2.5.1.gpkg`, Oil and Gas Infrastructure Mapping database,
  CC BY 4.0 — Zenodo 10.5281/zenodo.24505991). Only the two final simplified
  layers are kept in `atlas-data/datasets/global-oil-gas/`; raw exports and
  downloads stay in gitignored `atlas-data/.cache/global-oil-gas/`.
* Global geothermal projects: Global Energy Monitor — Global Geothermal Power
  Tracker, March 2026 (CC BY 4.0), official interim-map GeoJSON
  `ggpt_map_2026-03.geojson`; aggregated from unit records to project locations.
* Global CCS facilities: CCUS Policy Hub facility dataset (2026-Q2, data as of
  2026-10-28, public JSON; MIT code / records cite IEA CCUS Projects Database
  2026 + manual curation; Zenodo 10.5281/zenodo.21110615); records merged by
  shared map coordinate into representative points.
* TZ shallow-water area reuses the existing `world-shallow-0-5m` dataset
  (NOAA ETOPO1, public domain) via the `tz-shallow-world` package — no new
  dataset is produced here.

Re-run stages independently:

    python atlas-data/scripts/prepare_global_oil_gas.py all
    python atlas-data/scripts/prepare_global_oil_gas.py vectors registry
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_europe_atlas as pea  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "global-oil-gas"
CACHE_DIR = DATA_ROOT / ".cache" / "global-oil-gas"
MAP_SOURCE_DIR = Path(os.environ.get("MAP_SOURCE_DIR", "D:/map_source"))
OGIM_GPKG = MAP_SOURCE_DIR / "OGIM_v2.5.1.gpkg"

GEM_URL = "https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/interim_maps/ggpt_map_2026-03.geojson"
CCUS_URL = "https://liuh886.github.io/ccus-policy-hub/data/facilities.json"
CCUS_SUMMARY_URL = "https://liuh886.github.io/ccus-policy-hub/data/summary/facilities-distribution.json"
ACCESSED_AT = "2026-12-21"

CLEAN_EMPTY = {"", "N/A", "n/a", "None", "none", "null", "-"}

ON_OFFSHORE = {
    "offshore": ("海上区块", "Offshore block"),
    "onshore": ("陆上区块", "Onshore block"),
    "mixed": ("海陆复合区块", "Onshore + offshore"),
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

OGIM_LICENSE = {
    "name": "CC BY 4.0",
    "url": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "Oil and Gas Infrastructure Mapping (OGIM) database — O'Brien, Omara et al. (CC BY 4.0); Zenodo 10.5281/zenodo.24505991",
    "redistributable": True,
    "notes": "Derived from local OGIM v2.5.1 GeoPackage license blocks / basins; simplified and rounded for global display.",
}
OGIM_SOURCE = {
    "title": "Oil and Gas Infrastructure Mapping (OGIM) database v2.5.1 (local D:/map_source copy)",
    "publisher": "OGIM / Zenodo",
    "url": "https://doi.org/10.5281/zenodo.24505991",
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
    return "" if text in CLEAN_EMPTY else text


def find_ogr2ogr() -> str:
    for candidate in [
        os.environ.get("OGR2OGR", ""),
        shutil.which("ogr2ogr") or "",
        "D:/miniforge3/envs/xdem-dev/Library/bin/ogr2ogr.exe",
        "/d/miniforge3/envs/xdem-dev/Library/bin/ogr2ogr",
    ]:
        if candidate and Path(candidate).exists():
            return candidate
    raise RuntimeError("ogr2ogr not found; install GDAL or set OGR2OGR")


def export_ogim(layer: str, target: Path, simplify: float, select: str):
    ogr = find_ogr2ogr()
    target.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ogr, "-f", "GeoJSON", "-t_srs", "EPSG:4326", "-nlt", "PROMOTE_TO_MULTI",
        "-simplify", str(simplify), str(target), str(OGIM_GPKG), layer, "-select", select,
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def round_multipolygon(geom, ndigits: int):
    out = []
    for poly in geom.get("coordinates", []):
        rings = []
        for ring in poly:
            pts = []
            for pt in ring:
                p = [round(float(pt[0]), ndigits), round(float(pt[1]), ndigits)]
                if not pts or pts[-1] != p:
                    pts.append(p)
            if len(pts) >= 3 and pts[0] != pts[-1]:
                pts.append(pts[0])
            if len(pts) >= 4:
                rings.append(pts)
        if rings:
            out.append(rings)
    return {"type": "MultiPolygon", "coordinates": out} if out else None


def stage_vectors():
    if not OGIM_GPKG.exists():
        raise FileNotFoundError(f"OGIM GeoPackage not found: {OGIM_GPKG} (set MAP_SOURCE_DIR)")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    # ---- OGIM license blocks -------------------------------------------------
    blocks_raw = CACHE_DIR / "ogim-blocks-simplified.geojson"
    export_ogim("Oil_and_Natural_Gas_License_Blocks", blocks_raw, 0.06,
                "OGIM_ID,COUNTRY,REGION,ON_OFFSHORE,NAME,OPERATOR,AREA_KM2,CATEGORY")
    raw = json.loads(blocks_raw.read_text(encoding="utf-8"))
    block_feats = []
    dropped = 0
    for f in raw["features"]:
        geom = round_multipolygon(f["geometry"], 3)
        if not geom:
            dropped += 1
            continue
        p = f.get("properties") or {}
        key_raw = clean(p.get("ON_OFFSHORE")).upper()
        if "ONSHORE" in key_raw and "OFFSHORE" in key_raw:
            key = "mixed"
        elif "OFFSHORE" in key_raw:
            key = "offshore"
        else:
            key = "onshore"
        zh, en = ON_OFFSHORE[key]
        area = p.get("AREA_KM2")
        block_feats.append({
            "type": "Feature",
            "id": f"block-{p.get('OGIM_ID')}",
            "geometry": geom,
            "properties": {
                "id": p.get("OGIM_ID"),
                "name": clean(p.get("NAME")) or f"Block {p.get('OGIM_ID')}",
                "country": clean(p.get("COUNTRY")),
                "region": clean(p.get("REGION")),
                "operator": clean(p.get("OPERATOR")),
                "area_km2": round(float(area), 1) if isinstance(area, (int, float)) else None,
                "category": key,
                "type": zh,
                "type_en": en,
            },
        })
    dest = OUT_DIR / "oil-gas-blocks.geojson"
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": block_feats}, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"[write] {dest} ({len(block_feats)} features, dropped {dropped}, {dest.stat().st_size/1024:.1f} KB)")

    # ---- OGIM basins (exclude Antarctica speculative basins) -----------------
    basins_raw = CACHE_DIR / "ogim-basins-simplified.geojson"
    export_ogim("Oil_and_Natural_Gas_Basins", basins_raw, 0.14,
                "OGIM_ID,COUNTRY,REGION,ON_OFFSHORE,NAME,AREA_KM2,CATEGORY")
    raw = json.loads(basins_raw.read_text(encoding="utf-8"))
    basin_feats = []
    excluded = 0
    for f in raw["features"]:
        p = f.get("properties") or {}
        if clean(p.get("COUNTRY")).upper() == "ANTARCTICA":
            excluded += 1
            continue
        geom = round_multipolygon(f["geometry"], 2)
        if not geom:
            continue
        area = p.get("AREA_KM2")
        basin_feats.append({
            "type": "Feature",
            "id": f"basin-{p.get('OGIM_ID')}",
            "geometry": geom,
            "properties": {
                "id": p.get("OGIM_ID"),
                "name": clean(p.get("NAME")) or f"Basin {p.get('OGIM_ID')}",
                "country": clean(p.get("COUNTRY")),
                "region": clean(p.get("REGION")),
                "area_km2": round(float(area), 1) if isinstance(area, (int, float)) else None,
            },
        })
    dest = OUT_DIR / "oil-gas-basins.geojson"
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": basin_feats}, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"[write] {dest} ({len(basin_feats)} features, excluded Antarctica {excluded}, {dest.stat().st_size/1024:.1f} KB)")

    # ---- GEM global geothermal power tracker (aggregate units -> project) ----
    gem_path = pea.download(GEM_URL, CACHE_DIR / "ggpt_map_2026-03.geojson")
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
            key_cat = "operating"
        elif statuses & {"construction", "pre-construction", "announced"}:
            key_cat = "development"
        else:
            key_cat = "inactive"
        zh, en = GEOTHERMAL_STATUS[key_cat]
        name_counts = Counter(clean(p.get("name")) for p in props if clean(p.get("name")))
        name = name_counts.most_common(1)[0][0] if name_counts else f"Geothermal project {key}"
        country_counts = Counter(clean(p.get("country-area1")) for p in props if clean(p.get("country-area1")))
        country = country_counts.most_common(1)[0][0] if country_counts else ""
        tech_counts = Counter(clean(p.get("tech-type")) for p in props if clean(p.get("tech-type")) and clean(p.get("tech-type")) != "unknown type")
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
                "category": key_cat,
                "capacity_mw": round(cap, 1),
                "units": len(units),
                "technology": TECH_ZH.get(tech, tech),
                "technology_en": tech,
                "operator": operators[0] if operators else "",
                "start_year": str(min(years)) if years else "",
            },
        })
    geo_feats.sort(key=lambda f: (f["properties"]["category"], f["properties"]["name"]))
    dest = OUT_DIR / "world-geothermal-projects.geojson"
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": geo_feats}, fh, ensure_ascii=False, separators=(",", ":"))
    cats = Counter(f["properties"]["category"] for f in geo_feats)
    print(f"[write] {dest} ({len(geo_feats)} project locations from {len(gem.get('features', []))} units, {dict(cats)}, {dest.stat().st_size/1024:.1f} KB)")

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
        "Operational": 0,
        "Under construction": 1,
        "Planned": 2,
        "Suspended": 3,
        "Decommissioned": 4,
        "Cancelled": 5,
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
            key_cat = "active"
        elif "Planned" in statuses:
            key_cat = "planned"
        else:
            key_cat = "inactive"
        zh, en = CCUS_STATUS[key_cat]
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
                "category": key_cat,
                "project_count": len(items),
                "capacity_mtpa": round(sum(caps), 1),
                "precision_code": best_prec,
                "precision": prec_zh,
                "precision_en": prec_en,
                "representative_status": clean(rep.get("status")),
            },
        })
    ccus_feats.sort(key=lambda f: (f["properties"]["category"], -f["properties"]["project_count"]))
    dest = OUT_DIR / "world-ccus-facilities.geojson"
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": ccus_feats}, fh, ensure_ascii=False, separators=(",", ":"))
    cats = Counter(f["properties"]["category"] for f in ccus_feats)
    print(f"[write] {dest} ({len(ccus_feats)} merged points from {len(records)} records, {dict(cats)}, {dest.stat().st_size/1024:.1f} KB)")

    # Cross-check totals against the public CCUS Policy Hub summary distribution.
    try:
        summary_path = pea.download(CCUS_SUMMARY_URL, CACHE_DIR / "ccus-facilities-distribution.json")
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        g = summary.get("global") or {}
        total_cap = round(sum(f["properties"]["capacity_mtpa"] for f in ccus_feats), 1)
        print(f"[ccus-summary] facility records {len(records)} vs summary total {g.get('total_records')}; summed point capacity {total_cap} Mtpa vs summary all-status total "
              f"{round(float(g.get('pipeline_capacity_mtpa', 0)) + sum(v.get('capacity_mtpa', 0) for k, v in (g.get('by_status') or {}).items() if k in (summary.get('methodology', {}).get('inactive_statuses') or [])), 1)} Mtpa")
        if g.get("total_records") not in (None, len(records)):
            print("[ccus-summary] WARNING: record count differs from CCUS Policy Hub summary snapshot")
    except Exception as exc:
        print(f"[ccus-summary] skipped cross-check: {exc}")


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


def registry_definitions():
    return [
        geojson_entry(
            "global-oil-gas-blocks",
            "Global oil & gas licence blocks (OGIM v2.5.1, simplified)",
            "Worldwide oil and natural gas licence blocks from the OGIM database, classified as offshore / onshore / mixed, simplified to 0.06° and rounded for global display (2,795 blocks).",
            "oil-gas-blocks.geojson", ["MultiPolygon"],
            {
                "id": {"type": "number"}, "name": {"type": "string"}, "country": {"type": "string"},
                "region": {"type": "string"}, "operator": {"type": "string"},
                "area_km2": {"type": "number"}, "category": {"type": "string"},
                "type": {"type": "string"}, "type_en": {"type": "string"},
            },
            OGIM_SOURCE, OGIM_LICENSE, ["global", "oil-gas", "blocks", "polygons", "reusable", "showcase"],
            ["Simplified (0.06° tolerance) and rounded to 3 decimals for global-scale overview; not an official licence cadastre; OGIM coverage varies by country (e.g. dense offshore blocks in Norway)."],
        ),
        geojson_entry(
            "global-oil-gas-basins",
            "Global oil & gas sedimentary basins (OGIM v2.5.1, simplified)",
            "Oil and natural gas sedimentary basin outlines from OGIM v2.5.1 (Antarctica excluded), simplified to 0.14° for global context overlays.",
            "oil-gas-basins.geojson", ["MultiPolygon"],
            {"id": {"type": "number"}, "name": {"type": "string"}, "country": {"type": "string"}, "region": {"type": "string"}, "area_km2": {"type": "number"}},
            OGIM_SOURCE, OGIM_LICENSE, ["global", "oil-gas", "basins", "polygons", "reusable", "showcase"],
            ["Simplified (0.14° tolerance); broad geological provinces, not licence or production boundaries; Antarctica basins excluded."],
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

    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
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
    print(f"[registry] updated {len(defs)} global-oil-gas datasets in {registry_path}")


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
