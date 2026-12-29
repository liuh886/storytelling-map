#!/usr/bin/env python3
"""
Ingest public/CC-BY-4.0 maritime & onshore/offshore oil & gas datasets from
D:\\map_source into storytelling-map's atlas-data/datasets/maritime-energy/.

Pure Python + shapely + sqlite3 (no GDAL/fiona binary dependency required).
Produces compact, EPSG:4326 GeoJSON files with Douglas-Peucker simplification,
coordinate rounding, minimal UI fields, and updates atlas-data/registry.json.
"""
from __future__ import annotations

import hashlib
import json
import math
import sqlite3
import struct
import zipfile
from pathlib import Path

from shapely import wkb
from shapely.geometry import LineString, MultiLineString, Point, Polygon, MultiPolygon, mapping
from shapely.validation import make_valid

MAP_SOURCE = Path(r"D:\map_source")
REPO_ROOT = Path(r"D:\Documents\GitHub\storytelling-map")
OUT_DIR = REPO_ROOT / "atlas-data" / "datasets" / "maritime-energy"
DATA_REGISTRY = REPO_ROOT / "atlas-data" / "registry.json"
LAYER_REGISTRY = REPO_ROOT / "atlas-layers" / "registry.json"


# ---------------------------------------------------------------------------
# Minimal pure-Python Shapefile (.shp + .dbf) & GeoPackage WKB readers
# ---------------------------------------------------------------------------

def read_dbf(dbf_bytes: bytes) -> list[dict[str, str]]:
    num_records, header_len, rec_len = struct.unpack("<IHH", dbf_bytes[4:12])
    fields: list[tuple[str, str, int]] = []
    pos = 32
    while pos < header_len - 1 and dbf_bytes[pos] != 0x0D:
        name = dbf_bytes[pos : pos + 11].split(b"\x00")[0].decode("utf-8", errors="ignore")
        ftype = chr(dbf_bytes[pos + 11])
        flen = dbf_bytes[pos + 16]
        fields.append((name, ftype, flen))
        pos += 32
    rows: list[dict[str, str]] = []
    offset = header_len
    for _ in range(num_records):
        rec = dbf_bytes[offset : offset + rec_len]
        offset += rec_len
        if not rec:
            break
        if rec[0] == 0x2A:  # deleted record
            rows.append({})
            continue
        p = 1
        row: dict[str, str] = {}
        for name, _ftype, flen in fields:
            row[name] = rec[p : p + flen].decode("utf-8", errors="ignore").strip()
            p += flen
        rows.append(row)
    return rows


def iter_shp_geometries(shp_bytes: bytes):
    pos = 100
    total = len(shp_bytes)
    while pos + 8 <= total:
        _rec_num, content_words = struct.unpack(">ii", shp_bytes[pos : pos + 8])
        pos += 8
        content_len = content_words * 2
        end = pos + content_len
        if end > total:
            break
        stype = struct.unpack("<i", shp_bytes[pos : pos + 4])[0]
        if stype == 0:
            yield None
        elif stype in (1, 11, 21):  # Point / PointZ / PointM
            x, y = struct.unpack("<dd", shp_bytes[pos + 4 : pos + 20])
            yield Point(x, y) if math.isfinite(x) and math.isfinite(y) else None
        elif stype in (3, 13, 23):  # PolyLine / PolyLineZ / PolyLineM
            num_parts, num_pts = struct.unpack("<ii", shp_bytes[pos + 36 : pos + 44])
            parts = list(struct.unpack(f"<{num_parts}i", shp_bytes[pos + 44 : pos + 44 + 4 * num_parts]))
            pts_off = pos + 44 + 4 * num_parts
            pts = struct.unpack(f"<{num_pts * 2}d", shp_bytes[pts_off : pts_off + num_pts * 16])
            lines = []
            for i in range(num_parts):
                s = parts[i]
                e = parts[i + 1] if i + 1 < num_parts else num_pts
                coords = [(pts[k * 2], pts[k * 2 + 1]) for k in range(s, e)]
                if len(coords) >= 2:
                    lines.append(coords)
            if not lines:
                yield None
            elif len(lines) == 1:
                yield LineString(lines[0])
            else:
                yield MultiLineString(lines)
        else:
            yield None
        pos = end


def decode_gpkg_geom(blob: bytes | None):
    if not blob or len(blob) < 8 or blob[:2] != b"GP":
        return None
    flags = blob[3]
    env_code = (flags >> 1) & 0x07
    env_sizes = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
    offset = 8 + env_sizes.get(env_code, 0)
    if offset >= len(blob):
        return None
    try:
        return wkb.loads(blob[offset:])
    except Exception:
        return None


def round_coords(obj, prec: int):
    if isinstance(obj, float):
        return round(obj, prec)
    if isinstance(obj, (list, tuple)):
        return [round_coords(x, prec) for x in obj]
    if isinstance(obj, dict):
        return {k: round_coords(v, prec) for k, v in obj.items()}
    return obj


def clean_str(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    if s.upper() in ("N/A", "NA", "NONE", "NULL", "UNKNOWN", "-999", "-9999"):
        return ""
    return s


def clean_num(val, ndigits: int = 1):
    if val is None or val == "":
        return None
    try:
        f = float(val)
    except Exception:
        return None
    if not math.isfinite(f) or f <= -999:
        return None
    r = round(f, ndigits)
    return int(r) if ndigits == 0 or r.is_integer() else r


def normalize_domain(raw: str) -> str:
    u = clean_str(raw).upper()
    has_off = "OFFSHORE" in u
    has_on = "ONSHORE" in u
    if has_off and has_on:
        return "mixed"
    if has_off:
        return "offshore"
    if has_on:
        return "onshore"
    return "mixed"


def write_geojson(path: Path, features: list[dict]) -> tuple[int, str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(
        {"type": "FeatureCollection", "features": features},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    path.write_bytes(payload)
    digest = hashlib.sha256(payload).hexdigest()
    return len(payload), digest


# ---------------------------------------------------------------------------
# Builders for each of the 6 datasets
# ---------------------------------------------------------------------------

def build_eez_boundaries() -> tuple[list[dict], dict]:
    shp = (MAP_SOURCE / "World_EEZ_v12_20231025" / "eez_boundaries_v12.shp").read_bytes()
    dbf = (MAP_SOURCE / "World_EEZ_v12_20231025" / "eez_boundaries_v12.dbf").read_bytes()
    rows = read_dbf(dbf)
    geoms = list(iter_shp_geometries(shp))
    features = []
    for idx, (row, geom) in enumerate(zip(rows, geoms)):
        if geom is None or geom.is_empty:
            continue
        simp = geom.simplify(0.03, preserve_topology=False)
        if simp.is_empty:
            continue
        props = {
            "line_id": clean_str(row.get("LINE_ID")) or str(idx + 1),
            "name": clean_str(row.get("LINE_NAME")),
            "line_type": clean_str(row.get("LINE_TYPE")),
            "territory1": clean_str(row.get("TERRITORY1")),
            "sovereign1": clean_str(row.get("SOVEREIGN1")),
            "territory2": clean_str(row.get("TERRITORY2")),
            "sovereign2": clean_str(row.get("SOVEREIGN2")),
            "length_km": clean_num(row.get("LENGTH_KM"), 1),
        }
        features.append({
            "type": "Feature",
            "properties": props,
            "geometry": round_coords(mapping(simp), 3),
        })
    return features, {"geom_types": sorted({f["geometry"]["type"] for f in features})}


def build_emodnet_installations() -> tuple[list[dict], dict]:
    zp = MAP_SOURCE / "EU" / "EMODnet_HA_OG_Offshore_Installations_20240216.zip"
    with zipfile.ZipFile(zp) as zf:
        shp_name = [n for n in zf.namelist() if n.endswith(".shp")][0]
        dbf_name = [n for n in zf.namelist() if n.endswith(".dbf")][0]
        rows = read_dbf(zf.read(dbf_name))
        geoms = list(iter_shp_geometries(zf.read(shp_name)))
    features = []
    for idx, (row, geom) in enumerate(zip(rows, geoms)):
        if geom is None or geom.is_empty:
            continue
        lon, lat = geom.x, geom.y
        if not (-180 <= lon <= 180 and -85 <= lat <= 85):
            continue
        status = clean_str(row.get("STATUS"))
        is_op = status.lower() in ("operational", "operating", "active", "in use")
        props = {
            "id": clean_str(row.get("CODE")) or f"EMOD-{idx + 1}",
            "name": clean_str(row.get("NAME")) or "Offshore installation",
            "country": clean_str(row.get("COUNTRY")),
            "operator": clean_str(row.get("OPERATOR")),
            "category": "operational" if is_op else "non_operational",
            "status": status or "Unknown",
            "fac_type": clean_str(row.get("CATEGORY")),
            "function": clean_str(row.get("FUNCTION")),
            "product": clean_str(row.get("PRIM_PROD")),
            "water_depth_m": clean_num(row.get("WD_M"), 1),
        }
        features.append({
            "type": "Feature",
            "properties": props,
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
        })
    return features, {"geom_types": ["Point"]}


def build_ogim_datasets(con: sqlite3.Connection) -> dict[str, tuple[list[dict], dict]]:
    cur = con.cursor()
    out: dict[str, tuple[list[dict], dict]] = {}

    # 1. Sedimentary Basins (709 polygons)
    basins = []
    for row in cur.execute(
        'SELECT OGIM_ID, NAME, COUNTRY, REGION, ON_OFFSHORE, RESERVOIR_TYPE, AREA_KM2, geom '
        'FROM "Oil_and_Natural_Gas_Basins"'
    ):
        ogim_id, name, country, region, on_off, res_type, area_km2, blob = row
        geom = decode_gpkg_geom(blob)
        if geom is None or geom.is_empty:
            continue
        if not geom.is_valid:
            geom = make_valid(geom)
        simp = geom.simplify(0.05, preserve_topology=True)
        if simp.is_empty or simp.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        basins.append({
            "type": "Feature",
            "properties": {
                "id": str(ogim_id),
                "name": clean_str(name) or f"Basin {ogim_id}",
                "country": clean_str(country),
                "region": clean_str(region),
                "domain": normalize_domain(on_off),
                "reservoir_type": clean_str(res_type),
                "area_km2": clean_num(area_km2, 0),
            },
            "geometry": round_coords(mapping(simp), 3),
        })
    out["world-oil-gas-basins"] = (basins, {"geom_types": sorted({f["geometry"]["type"] for f in basins})})

    # 2. License Blocks (2,795 polygons — Norway, UK, Denmark, Australia, India, Kazakhstan, etc.)
    blocks = []
    cur.execute('PRAGMA table_info("Oil_and_Natural_Gas_License_Blocks")')
    blk_cols = {r[1] for r in cur.fetchall()}
    name_col = "NAME" if "NAME" in blk_cols else ("BLOCK_NAME" if "BLOCK_NAME" in blk_cols else "OGIM_ID")
    op_col = "OPERATOR" if "OPERATOR" in blk_cols else "NULL"
    area_col = "AREA_KM2" if "AREA_KM2" in blk_cols else "NULL"
    for row in cur.execute(
        f'SELECT OGIM_ID, "{name_col}", COUNTRY, {op_col}, ON_OFFSHORE, {area_col}, geom '
        'FROM "Oil_and_Natural_Gas_License_Blocks"'
    ):
        ogim_id, name, country, operator, on_off, area_km2, blob = row
        geom = decode_gpkg_geom(blob)
        if geom is None or geom.is_empty:
            continue
        if not geom.is_valid:
            geom = make_valid(geom)
        simp = geom.simplify(0.015, preserve_topology=True)
        if simp.is_empty or simp.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        blocks.append({
            "type": "Feature",
            "properties": {
                "id": str(ogim_id),
                "name": clean_str(name) or f"Block {ogim_id}",
                "country": clean_str(country),
                "operator": clean_str(operator),
                "domain": normalize_domain(on_off),
                "area_km2": clean_num(area_km2, 1),
            },
            "geometry": round_coords(mapping(simp), 3),
        })
    out["world-oil-gas-license-blocks"] = (blocks, {"geom_types": sorted({f["geometry"]["type"] for f in blocks})})

    # 3. Offshore Platforms (excluding REMOVED stubs so standing/active platforms are clean)
    platforms = []
    for row in cur.execute(
        'SELECT OGIM_ID, FAC_NAME, COUNTRY, OPERATOR, FAC_STATUS, FAC_TYPE, COMMODITY, LATITUDE, LONGITUDE '
        'FROM "Offshore_Platforms" '
        "WHERE UPPER(COALESCE(FAC_STATUS, '')) != 'REMOVED'"
    ):
        ogim_id, name, country, operator, status, fac_type, commodity, lat, lon = row
        if lat is None or lon is None or not (-180 <= lon <= 180 and -85 <= lat <= 85):
            continue
        st_u = clean_str(status).upper()
        cat = "active" if any(k in st_u for k in ("IN SERVICE", "OPERAT", "ACTIVE")) else "other"
        platforms.append({
            "type": "Feature",
            "properties": {
                "id": str(ogim_id),
                "name": clean_str(name) or "Offshore Platform",
                "country": clean_str(country),
                "operator": clean_str(operator),
                "category": cat,
                "status": clean_str(status) or "Unspecified",
                "fac_type": clean_str(fac_type) or "Offshore Platform",
                "commodity": clean_str(commodity),
            },
            "geometry": {"type": "Point", "coordinates": [round(float(lon), 4), round(float(lat), 4)]},
        })
    out["world-offshore-platforms"] = (platforms, {"geom_types": ["Point"]})

    # 4. Onshore & Coastal Midstream/Downstream Oil & Gas Facilities (LNG + Refineries + Petroleum Terminals)
    onshore = []
    for table, cat in [
        ("LNG_Facilities", "lng"),
        ("Crude_Oil_Refineries", "refinery"),
        ("Petroleum_Terminals", "terminal"),
    ]:
        for row in cur.execute(
            f'SELECT OGIM_ID, FAC_NAME, COUNTRY, STATE_PROV, OPERATOR, FAC_STATUS, FAC_TYPE, COMMODITY, ON_OFFSHORE, LATITUDE, LONGITUDE '
            f'FROM "{table}"'
        ):
            ogim_id, name, country, state, operator, status, fac_type, commodity, on_off, lat, lon = row
            if lat is None or lon is None or not (-180 <= lon <= 180 and -85 <= lat <= 85):
                continue
            onshore.append({
                "type": "Feature",
                "properties": {
                    "id": f"{cat}-{ogim_id}",
                    "name": clean_str(name) or f"{cat.upper()} Facility",
                    "country": clean_str(country),
                    "state_prov": clean_str(state),
                    "operator": clean_str(operator),
                    "category": cat,
                    "fac_type": clean_str(fac_type),
                    "status": clean_str(status) or "Unspecified",
                    "commodity": clean_str(commodity),
                    "domain": normalize_domain(on_off or "ONSHORE"),
                },
                "geometry": {"type": "Point", "coordinates": [round(float(lon), 4), round(float(lat), 4)]},
            })
    out["world-onshore-oil-gas-facilities"] = (onshore, {"geom_types": ["Point"]})

    return out


# ---------------------------------------------------------------------------
# Registry upsert helpers
# ---------------------------------------------------------------------------

def upsert_by_id(items: list[dict], new_entries: list[dict]) -> list[dict]:
    index = {entry["id"]: i for i, entry in enumerate(items)}
    for entry in new_entries:
        if entry["id"] in index:
            items[index[entry["id"]]] = entry
        else:
            index[entry["id"]] = len(items)
            items.append(entry)
    return items


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict] = {}

    # 1. EEZ
    feats, meta = build_eez_boundaries()
    p = OUT_DIR / "world-eez-boundaries.geojson"
    sz, sha = write_geojson(p, feats)
    results["world-eez-boundaries"] = {"count": len(feats), "sizeBytes": sz, "sha256": sha, **meta}

    # 2. EMODnet Installations
    feats, meta = build_emodnet_installations()
    p = OUT_DIR / "europe-emodnet-installations.geojson"
    sz, sha = write_geojson(p, feats)
    results["europe-emodnet-installations"] = {"count": len(feats), "sizeBytes": sz, "sha256": sha, **meta}

    # 3. OGIM layers
    con = sqlite3.connect(f"file:{MAP_SOURCE / 'OGIM_v2.5.1.gpkg'}?mode=ro", uri=True)
    try:
        ogim_map = build_ogim_datasets(con)
    finally:
        con.close()

    for ds_id, (feats, meta) in ogim_map.items():
        p = OUT_DIR / f"{ds_id}.geojson"
        sz, sha = write_geojson(p, feats)
        results[ds_id] = {"count": len(feats), "sizeBytes": sz, "sha256": sha, **meta}

    print("=== GENERATED GEOJSON DATASETS ===")
    for ds_id, info in results.items():
        print(f" - {ds_id}: {info['count']:,} features, {info['sizeBytes']/1024:.1f} KB, geoms={info['geom_types']}")

    # Update atlas-data/registry.json
    reg = json.loads(DATA_REGISTRY.read_text(encoding="utf-8"))
    new_ds_entries = [
        {
            "id": "world-eez-boundaries",
            "title": "全球 200 海里专属经济区边界线（Marine Regions EEZ v12）",
            "description": "Global maritime boundary lines (200 NM EEZ, median lines, treaties) from Flanders Marine Institute (VLIZ) Marine Regions v12, Douglas-Peucker simplified (0.03°) for lightweight cartographic overlay.",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-eez-boundaries.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": results["world-eez-boundaries"]["geom_types"],
            "featureIdField": "line_id",
            "fields": {
                "line_id": {"type": "string", "description": "Marine Regions boundary line ID"},
                "name": {"type": "string", "description": "Boundary line name"},
                "line_type": {"type": "string", "description": "Boundary type (200 NM, Treaty, Median line, etc.)"},
                "territory1": {"type": "string", "description": "Primary territory"},
                "sovereign1": {"type": "string", "description": "Primary sovereign"},
                "territory2": {"type": "string", "description": "Adjacent territory (if bilateral)"},
                "sovereign2": {"type": "string", "description": "Adjacent sovereign (if bilateral)"},
                "length_km": {"type": "number", "unit": "km", "description": "Segment length in km"}
            },
            "source": {
                "title": "Maritime Boundaries Geodatabase: Maritime Boundaries and Exclusive Economic Zones (200NM), version 12",
                "publisher": "Flanders Marine Institute (VLIZ)",
                "url": "https://www.marineregions.org/",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "Flanders Marine Institute (2023). Maritime Boundaries Geodatabase v12 (CC BY 4.0, marineregions.org).",
                "redistributable": True
            },
            "version": "v12-20231025-simp0.03",
            "checksum": {"algorithm": "sha256", "value": results["world-eez-boundaries"]["sha256"]},
            "sizeBytes": results["world-eez-boundaries"]["sizeBytes"],
            "caveats": [
                "Simplified to 0.03° for web cartography; for visual reference only, not for legal or navigational delimitation."
            ],
            "tags": ["eez", "maritime", "boundaries", "global", "marineregions"]
        },
        {
            "id": "world-oil-gas-basins",
            "title": "全球油气沉积盆地（OGIM v2.5.1）",
            "description": "709 sedimentary oil & gas basins worldwide (offshore, onshore and mixed) from EDF Oil & Gas Infrastructure Mapping (OGIM) v2.5.1, simplified (0.05°) for global geological context.",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-oil-gas-basins.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": results["world-oil-gas-basins"]["geom_types"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string", "description": "Sedimentary basin name"},
                "country": {"type": "string"},
                "region": {"type": "string"},
                "domain": {"type": "string", "description": "offshore / onshore / mixed"},
                "reservoir_type": {"type": "string"},
                "area_km2": {"type": "number", "unit": "km²"}
            },
            "source": {
                "title": "Oil and Gas Infrastructure Mapping (OGIM) Database v2.5.1 — Oil_and_Natural_Gas_Basins",
                "publisher": "Environmental Defense Fund (EDF) & MethaneSAT",
                "url": "https://zenodo.org/records/11660052",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).",
                "redistributable": True
            },
            "version": "ogim-2.5.1-simp0.05",
            "checksum": {"algorithm": "sha256", "value": results["world-oil-gas-basins"]["sha256"]},
            "sizeBytes": results["world-oil-gas-basins"]["sizeBytes"],
            "caveats": [
                "Simplified to 0.05° for global overview; coverage varies by national geological survey reporting."
            ],
            "tags": ["oil-gas", "basins", "geology", "global", "ogim"]
        },
        {
            "id": "world-oil-gas-license-blocks",
            "title": "全球重点海域与陆地油气矿权区块（OGIM v2.5.1）",
            "description": "2,795 oil & gas license blocks (primarily Norway, UK, Denmark, Australia, India, Kazakhstan, New Zealand and Bangladesh) from EDF OGIM v2.5.1, simplified (0.015°).",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-oil-gas-license-blocks.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": results["world-oil-gas-license-blocks"]["geom_types"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string", "description": "License block name"},
                "country": {"type": "string"},
                "operator": {"type": "string"},
                "domain": {"type": "string", "description": "offshore / onshore / mixed"},
                "area_km2": {"type": "number", "unit": "km²"}
            },
            "source": {
                "title": "Oil and Gas Infrastructure Mapping (OGIM) Database v2.5.1 — Oil_and_Natural_Gas_License_Blocks",
                "publisher": "Environmental Defense Fund (EDF) & MethaneSAT",
                "url": "https://zenodo.org/records/11660052",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).",
                "redistributable": True
            },
            "version": "ogim-2.5.1-simp0.015",
            "checksum": {"algorithm": "sha256", "value": results["world-oil-gas-license-blocks"]["sha256"]},
            "sizeBytes": results["world-oil-gas-license-blocks"]["sizeBytes"],
            "caveats": [
                "Represents countries with public license-block cadastres in OGIM v2.5.1 (not exhaustive globally)."
            ],
            "tags": ["oil-gas", "license-blocks", "offshore", "onshore", "ogim"]
        },
        {
            "id": "world-offshore-platforms",
            "title": "全球海上油气平台（OGIM v2.5.1，排除已拆除）",
            "description": "Standing and active offshore oil & gas platforms worldwide from EDF OGIM v2.5.1 (excluding REMOVED records).",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-offshore-platforms.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": ["Point"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "country": {"type": "string"},
                "operator": {"type": "string"},
                "category": {"type": "string", "description": "active / other"},
                "status": {"type": "string"},
                "fac_type": {"type": "string"},
                "commodity": {"type": "string"}
            },
            "source": {
                "title": "Oil and Gas Infrastructure Mapping (OGIM) Database v2.5.1 — Offshore_Platforms",
                "publisher": "Environmental Defense Fund (EDF) & MethaneSAT",
                "url": "https://zenodo.org/records/11660052",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).",
                "redistributable": True
            },
            "version": "ogim-2.5.1-active",
            "checksum": {"algorithm": "sha256", "value": results["world-offshore-platforms"]["sha256"]},
            "sizeBytes": results["world-offshore-platforms"]["sizeBytes"],
            "caveats": [
                "Excludes 4,597 records marked REMOVED in OGIM v2.5.1; records with unspecified status are retained as 'other'."
            ],
            "tags": ["oil-gas", "offshore", "platforms", "global", "ogim"]
        },
        {
            "id": "world-onshore-oil-gas-facilities",
            "title": "全球陆地与沿海油气中下游设施（LNG·炼厂·储运终端，OGIM v2.5.1）",
            "description": "4,893 onshore and coastal midstream/downstream oil & gas facilities from EDF OGIM v2.5.1: LNG liquefaction/regasification terminals (526), crude oil refineries (686), and petroleum storage/marine terminals (3,681).",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-onshore-oil-gas-facilities.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": ["Point"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "country": {"type": "string"},
                "state_prov": {"type": "string"},
                "operator": {"type": "string"},
                "category": {"type": "string", "description": "lng / refinery / terminal"},
                "fac_type": {"type": "string"},
                "status": {"type": "string"},
                "commodity": {"type": "string"},
                "domain": {"type": "string", "description": "onshore / offshore / mixed"}
            },
            "source": {
                "title": "Oil and Gas Infrastructure Mapping (OGIM) Database v2.5.1 — LNG_Facilities, Crude_Oil_Refineries & Petroleum_Terminals",
                "publisher": "Environmental Defense Fund (EDF) & MethaneSAT",
                "url": "https://zenodo.org/records/11660052",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).",
                "redistributable": True
            },
            "version": "ogim-2.5.1-midstream",
            "checksum": {"algorithm": "sha256", "value": results["world-onshore-oil-gas-facilities"]["sha256"]},
            "sizeBytes": results["world-onshore-oil-gas-facilities"]["sizeBytes"],
            "caveats": [
                "Combines LNG facilities, crude oil refineries, and petroleum terminals to complement GEM upstream extraction points."
            ],
            "tags": ["oil-gas", "onshore", "lng", "refinery", "terminal", "global", "ogim"]
        },
        {
            "id": "europe-emodnet-installations",
            "title": "欧洲海上油气设施（EMODnet 2024）",
            "description": "1,617 European offshore oil & gas installations (North Sea, Mediterranean, Black Sea) from EMODnet Human Activities (2024-02-16) with operator, function, primary product, and water depth.",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/europe-emodnet-installations.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": ["Point"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "country": {"type": "string"},
                "operator": {"type": "string"},
                "category": {"type": "string", "description": "operational / non_operational"},
                "status": {"type": "string"},
                "fac_type": {"type": "string"},
                "function": {"type": "string"},
                "product": {"type": "string"},
                "water_depth_m": {"type": "number", "unit": "m"}
            },
            "source": {
                "title": "EMODnet Human Activities — Offshore Installations (2024-02-16)",
                "publisher": "European Marine Observation and Data Network (EMODnet)",
                "url": "https://emodnet.ec.europa.eu/en/human-activities",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "EMODnet Human Activities — Offshore Installations 2024-02-16 (CC BY 4.0).",
                "redistributable": True
            },
            "version": "2024-02-16",
            "checksum": {"algorithm": "sha256", "value": results["europe-emodnet-installations"]["sha256"]},
            "sizeBytes": results["europe-emodnet-installations"]["sizeBytes"],
            "caveats": [
                "Regional European dataset; overlaps geographically with global OGIM offshore platforms in European seas."
            ],
            "tags": ["oil-gas", "offshore", "europe", "emodnet", "installations"]
        }
    ]
    reg["datasets"] = upsert_by_id(reg["datasets"], new_ds_entries)
    DATA_REGISTRY.write_text(json.dumps(reg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Update atlas-layers/registry.json
    lreg = json.loads(LAYER_REGISTRY.read_text(encoding="utf-8"))
    new_layer_entries = [
        {
            "id": "world-eez-boundaries",
            "catalogGroup": "base",
            "title": {"zh": "全球专属经济区边界（EEZ 200海里）", "en": "Global EEZ maritime boundaries (200 NM)"},
            "description": {
                "zh": "VLIZ Marine Regions v12 全球 200 海里专属经济区、条约与等距线（0.03° 抽稀），虚线叠加在海洋底图上。",
                "en": "VLIZ Marine Regions v12 global 200 NM EEZ, treaty and median boundary lines (0.03° simplified), dashed maritime reference."
            },
            "recipe": "lines",
            "data": {"dataset": "world-eez-boundaries"},
            "params": {
                "color": "#5ec2e6",
                "width": 0.9,
                "opacity": 0.48,
                "dash": [4, 3]
            },
            "toggleable": True,
            "legend": {
                "title": {"zh": "海权边界（EEZ v12）", "en": "Maritime boundaries (EEZ v12)"},
                "items": [
                    {"label": {"zh": "200 海里专属经济区 / 海域界线", "en": "200 NM EEZ / maritime boundary"}, "color": "#5ec2e6", "shape": "line"}
                ]
            },
            "tooltip": [
                {"field": "name", "label": {"zh": "界线名称", "en": "Boundary"}},
                {"field": "line_type", "label": {"zh": "类型", "en": "Type"}},
                {"field": "sovereign1", "label": {"zh": "所属方 1", "en": "Sovereign 1"}},
                {"field": "sovereign2", "label": {"zh": "所属方 2", "en": "Sovereign 2"}},
                {"field": "length_km", "label": {"zh": "长度（km）", "en": "Length (km)"}}
            ],
            "tags": ["eez", "maritime", "boundaries", "global", "reusable"],
            "scope": "global"
        },
        {
            "id": "global-oil-gas-basins",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球油气沉积盆地（OGIM）", "en": "Global oil & gas sedimentary basins (OGIM)"},
            "description": {
                "zh": "EDF OGIM v2.5.1 全球 709 个沉积盆地多边形，按海上、陆地与海陆过渡带区分着色。",
                "en": "709 global oil & gas sedimentary basins from EDF OGIM v2.5.1, styled by offshore, onshore, and mixed domains."
            },
            "recipe": "polygons",
            "data": {"dataset": "world-oil-gas-basins"},
            "params": {
                "categoryField": "domain",
                "categories": {
                    "offshore": {
                        "label": {"zh": "海上盆地", "en": "Offshore basin"},
                        "color": "#1e7fa6",
                        "fillOpacity": 0.18,
                        "strokeColor": "#4fb4d8",
                        "strokeWidth": 1.0
                    },
                    "mixed": {
                        "label": {"zh": "海陆跨界盆地", "en": "Onshore / offshore basin"},
                        "color": "#4f8a7c",
                        "fillOpacity": 0.16,
                        "strokeColor": "#7ec2b0",
                        "strokeWidth": 1.0
                    },
                    "onshore": {
                        "label": {"zh": "陆上盆地", "en": "Onshore basin"},
                        "color": "#b07d4f",
                        "fillOpacity": 0.16,
                        "strokeColor": "#d9a574",
                        "strokeWidth": 1.0
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "油气沉积盆地（OGIM v2.5.1）", "en": "Sedimentary basins (OGIM v2.5.1)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "盆地名称", "en": "Basin"}},
                {"field": "country", "label": {"zh": "国家/地区", "en": "Country"}},
                {"field": "domain", "label": {"zh": "海陆属性", "en": "Domain"}},
                {"field": "area_km2", "label": {"zh": "面积（km²）", "en": "Area (km²)"}}
            ],
            "tags": ["oil-gas", "basins", "global", "ogim"],
            "scope": "global"
        },
        {
            "id": "global-oil-gas-license-blocks",
            "catalogGroup": "global-energy",
            "title": {"zh": "油气矿权区块（OGIM 公开区块）", "en": "Oil & gas license blocks (OGIM)"},
            "description": {
                "zh": "EDF OGIM v2.5.1 公开矿权区块（2,795 个，重点覆盖挪威、英国、丹麦、澳大利亚、印度、哈萨克斯坦等海域与陆地）。",
                "en": "2,795 public oil & gas license blocks from EDF OGIM v2.5.1 (Norway, UK, Denmark, Australia, India, Kazakhstan, etc.)."
            },
            "recipe": "polygons",
            "data": {"dataset": "world-oil-gas-license-blocks"},
            "params": {
                "categoryField": "domain",
                "categories": {
                    "offshore": {
                        "label": {"zh": "海上矿权区块", "en": "Offshore license block"},
                        "color": "#14b8a6",
                        "fillOpacity": 0.24,
                        "strokeColor": "#5eead4",
                        "strokeWidth": 0.9
                    },
                    "mixed": {
                        "label": {"zh": "海陆过渡区块", "en": "Mixed license block"},
                        "color": "#38bdf8",
                        "fillOpacity": 0.22,
                        "strokeColor": "#7dd3fc",
                        "strokeWidth": 0.9
                    },
                    "onshore": {
                        "label": {"zh": "陆上矿权区块", "en": "Onshore license block"},
                        "color": "#f59e0b",
                        "fillOpacity": 0.22,
                        "strokeColor": "#fcd34d",
                        "strokeWidth": 0.9
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "油气矿权区块（OGIM）", "en": "License blocks (OGIM)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "区块", "en": "Block"}},
                {"field": "country", "label": {"zh": "国家", "en": "Country"}},
                {"field": "operator", "label": {"zh": "作业者", "en": "Operator"}},
                {"field": "domain", "label": {"zh": "海陆属性", "en": "Domain"}},
                {"field": "area_km2", "label": {"zh": "面积（km²）", "en": "Area (km²)"}}
            ],
            "tags": ["oil-gas", "license-blocks", "global", "ogim"],
            "scope": "global"
        },
        {
            "id": "global-offshore-platforms",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球海上油气平台（OGIM）", "en": "Global offshore oil & gas platforms (OGIM)"},
            "description": {
                "zh": "EDF OGIM v2.5.1 全球海上油气平台（已排除拆除记录），以冷青色符号标示海上作业设施。",
                "en": "Global offshore oil & gas platforms from EDF OGIM v2.5.1 (excluding removed structures), styled in marine cyan."
            },
            "recipe": "symbols",
            "data": {"dataset": "world-offshore-platforms"},
            "params": {
                "categoryField": "category",
                "categories": {
                    "active": {
                        "label": {"zh": "在役海上平台", "en": "Active offshore platform"},
                        "color": "#22d3ee",
                        "shape": "circle",
                        "sizePx": 4.2,
                        "strokeColor": "#083344",
                        "strokeWidth": 0.6
                    },
                    "other": {
                        "label": {"zh": "其他 / 状态未注海上平台", "en": "Other / status unspecified"},
                        "color": "#67e8f9",
                        "shape": "ring",
                        "sizePx": 3.8,
                        "strokeColor": "#0e7490",
                        "strokeWidth": 0.6
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "海上油气平台（OGIM v2.5.1）", "en": "Offshore platforms (OGIM v2.5.1)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "平台名称", "en": "Platform"}},
                {"field": "country", "label": {"zh": "国家/海域", "en": "Country"}},
                {"field": "fac_type", "label": {"zh": "设施类型", "en": "Type"}},
                {"field": "status", "label": {"zh": "状态", "en": "Status"}},
                {"field": "operator", "label": {"zh": "作业者", "en": "Operator"}},
                {"field": "commodity", "label": {"zh": "油气品种", "en": "Commodity"}}
            ],
            "tags": ["oil-gas", "offshore", "platforms", "global", "ogim"],
            "scope": "global"
        },
        {
            "id": "global-onshore-oil-gas-facilities",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球陆地油气设施（LNG·炼厂·储运终端）", "en": "Global onshore oil & gas facilities (LNG · Refineries · Terminals)"},
            "description": {
                "zh": "EDF OGIM v2.5.1 陆地与沿海中下游关键油气设施（4,893 座）：LNG 液化/接收站（526）、原油炼厂（686）与石油储运终端（3,681）。",
                "en": "4,893 onshore and coastal oil & gas facilities from EDF OGIM v2.5.1: LNG terminals (526), crude oil refineries (686), and petroleum terminals (3,681)."
            },
            "recipe": "symbols",
            "data": {"dataset": "world-onshore-oil-gas-facilities"},
            "params": {
                "categoryField": "category",
                "categories": {
                    "lng": {
                        "label": {"zh": "LNG 液化 / 接收站", "en": "LNG facility"},
                        "color": "#f97316",
                        "shape": "diamond",
                        "sizePx": 5.2,
                        "strokeColor": "#fff7ed",
                        "strokeWidth": 0.7
                    },
                    "refinery": {
                        "label": {"zh": "原油炼厂", "en": "Crude oil refinery"},
                        "color": "#ef4444",
                        "shape": "square",
                        "sizePx": 4.8,
                        "strokeColor": "#fef2f2",
                        "strokeWidth": 0.65
                    },
                    "terminal": {
                        "label": {"zh": "石油储运终端", "en": "Petroleum terminal"},
                        "color": "#f59e0b",
                        "shape": "circle",
                        "sizePx": 3.8,
                        "strokeColor": "#451a03",
                        "strokeWidth": 0.55
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "陆地与沿海油气设施（OGIM v2.5.1）", "en": "Onshore & coastal oil & gas (OGIM v2.5.1)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "设施名称", "en": "Facility"}},
                {"field": "category", "label": {"zh": "类别", "en": "Category"}},
                {"field": "country", "label": {"zh": "国家", "en": "Country"}},
                {"field": "operator", "label": {"zh": "作业者", "en": "Operator"}},
                {"field": "status", "label": {"zh": "状态", "en": "Status"}},
                {"field": "fac_type", "label": {"zh": "类型细分", "en": "Subtype"}}
            ],
            "tags": ["oil-gas", "onshore", "lng", "refinery", "terminal", "global", "ogim"],
            "scope": "global"
        },
        {
            "id": "europe-emodnet-installations",
            "catalogGroup": "global-energy",
            "title": {"zh": "欧洲海上油气设施（EMODnet）", "en": "European offshore oil & gas installations (EMODnet)"},
            "description": {
                "zh": "EMODnet Human Activities 2024 欧洲海域 1,617 座海上油气设施，含水深、作业者、功能与主产油气信息。",
                "en": "1,617 European offshore oil & gas installations from EMODnet Human Activities (2024) with water depth, operator, function and primary product."
            },
            "recipe": "symbols",
            "data": {"dataset": "europe-emodnet-installations"},
            "params": {
                "categoryField": "category",
                "categories": {
                    "operational": {
                        "label": {"zh": "在役设施（欧洲）", "en": "Operational (Europe)"},
                        "color": "#38bdf8",
                        "shape": "diamond",
                        "sizePx": 4.8,
                        "strokeColor": "#f0f9ff",
                        "strokeWidth": 0.65
                    },
                    "non_operational": {
                        "label": {"zh": "停产 / 关停 / 其他", "en": "Non-operational / other"},
                        "color": "#94a3b8",
                        "shape": "ring",
                        "sizePx": 4.0,
                        "strokeColor": "#e2e8f0",
                        "strokeWidth": 0.55
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "欧洲海上设施（EMODnet 2024）", "en": "EU offshore installations (EMODnet 2024)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "设施名称", "en": "Installation"}},
                {"field": "country", "label": {"zh": "国家", "en": "Country"}},
                {"field": "operator", "label": {"zh": "作业者", "en": "Operator"}},
                {"field": "status", "label": {"zh": "状态", "en": "Status"}},
                {"field": "product", "label": {"zh": "主产", "en": "Primary product"}},
                {"field": "water_depth_m", "label": {"zh": "水深（m）", "en": "Water depth (m)"}}
            ],
            "tags": ["oil-gas", "offshore", "europe", "emodnet"],
            "scope": "regional"
        }
    ]
    lreg["layers"] = upsert_by_id(lreg["layers"], new_layer_entries)
    LAYER_REGISTRY.write_text(json.dumps(lreg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Updated atlas-data/registry.json and atlas-layers/registry.json cleanly.")


if __name__ == "__main__":
    main()
