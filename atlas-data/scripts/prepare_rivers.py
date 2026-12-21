#!/usr/bin/env python3
"""Prepare the reusable global rivers layer (Natural Earth 10m, public domain).

Raw Natural Earth GeoJSON is cached under gitignored
`atlas-data/.cache/rivers/`; the compact simplified layer is written to
`atlas-data/datasets/world/rivers-10m.geojson` and registered in
`atlas-data/registry.json` for reuse in any Map Atlas map.

    python atlas-data/scripts/prepare_rivers.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

from shapely.geometry import LineString, MultiLineString, mapping, shape
from shapely.ops import linemerge

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_europe_atlas as pea  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "world"
CACHE_DIR = DATA_ROOT / ".cache" / "rivers"
OUT_FILE = OUT_DIR / "rivers-10m.geojson"

NE_RIVERS_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
    "geojson/ne_10m_rivers_lake_centerlines.geojson"
)
ACCESSED_AT = "2026-12-21"


def round_coords(coords, digits=4):
    return [[round(float(x), digits), round(float(y), digits)] for x, y in coords]


def simplify_geometry(geom, tolerance=0.01):
    if geom.is_empty:
        return None
    if geom.geom_type == "LineString":
        simplified = geom.simplify(tolerance, preserve_topology=False)
        if simplified.is_empty or len(simplified.coords) < 2:
            return None
        return {"type": "LineString", "coordinates": round_coords(simplified.coords)}
    if geom.geom_type == "MultiLineString":
        parts = []
        for line in geom.geoms:
            simplified = line.simplify(tolerance, preserve_topology=False)
            if simplified.is_empty or len(simplified.coords) < 2:
                continue
            parts.append(round_coords(simplified.coords))
        if not parts:
            return None
        if len(parts) == 1:
            return {"type": "LineString", "coordinates": parts[0]}
        return {"type": "MultiLineString", "coordinates": parts}
    return None


def source():
    return {
        "title": "Natural Earth 1:10m rivers and lake centerlines",
        "publisher": "Natural Earth",
        "url": NE_RIVERS_URL,
        "accessedAt": ACCESSED_AT,
    }


def license_obj():
    return {
        "name": "Public Domain",
        "url": "https://www.naturalearthdata.com/about/terms-of-use/",
        "attribution": "Made with Natural Earth",
        "redistributable": True,
        "notes": "Natural Earth 1:10m rivers and lake centerlines, simplified to 0.01° for compact offline world overlays.",
    }


def stage_vectors():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = pea.download(NE_RIVERS_URL, CACHE_DIR / "ne_10m_rivers.geojson")
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    features = []
    skipped = 0
    for index, feature in enumerate(raw.get("features", [])):
        geom_data = feature.get("geometry")
        if not geom_data:
            continue
        try:
            geom = shape(geom_data)
            if not geom.is_valid:
                geom = geom.buffer(0)
            if geom.geom_type == "MultiLineString":
                geom = linemerge(geom)
            simplified = simplify_geometry(geom, tolerance=0.01)
        except Exception:
            simplified = None
        if not simplified:
            skipped += 1
            continue
        props = feature.get("properties") or {}
        featurecla = props.get("featurecla") or "River"
        features.append(
            {
                "type": "Feature",
                "id": f"river-{index}",
                "geometry": simplified,
                "properties": {
                    "name": props.get("name") or "",
                    "name_en": props.get("name_en") or props.get("name") or "",
                    "featurecla": featurecla,
                    "featurecla_zh": "湖泊中线" if featurecla == "Lake Centerline" else "河流",
                    "class": "lake" if featurecla == "Lake Centerline" else "river",
                    "scalerank": float(props.get("scalerank") or 0),
                },
            }
        )
    pea.write_geojson(OUT_FILE, features)
    print(f"[rivers] {len(features)} features ({skipped} skipped) -> {OUT_FILE}")


def stage_registry():
    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    data = OUT_FILE.read_bytes()
    entry = {
        "id": "world-rivers-10m",
        "title": "World rivers & lake centerlines (Natural Earth 1:10m, simplified)",
        "description": "Global rivers and lake centerlines from Natural Earth 1:10m, simplified to a 0.01° tolerance and trimmed to compact name / class / scalerank fields; reusable for any world or regional map.",
        "format": "geojson",
        "path": "atlas-data/datasets/world/rivers-10m.geojson",
        "crs": "EPSG:4326",
        "geometryTypes": ["LineString", "MultiLineString"],
        "fields": {
            "name": {"type": "string"},
            "name_en": {"type": "string"},
            "featurecla": {"type": "string"},
            "featurecla_zh": {"type": "string"},
            "class": {"type": "string"},
            "scalerank": {"type": "number"},
        },
        "source": source(),
        "license": license_obj(),
        "version": "2026-12-21",
        "tags": ["global", "rivers", "hydrography", "reusable", "lines"],
        "caveats": [
            "Simplified Natural Earth 1:10m overview (0.01° tolerance); major rivers and lake centerlines only — not a navigation or hydrological dataset."
        ],
        "sizeBytes": len(data),
        "checksum": {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()},
    }
    by_id = {d["id"]: i for i, d in enumerate(registry.get("datasets", []))}
    if "world-rivers-10m" in by_id:
        registry["datasets"][by_id["world-rivers-10m"]] = entry
    else:
        registry.setdefault("datasets", []).append(entry)
    registry_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[registry] updated world-rivers-10m (total {len(registry['datasets'])} datasets)")


if __name__ == "__main__":
    stage_vectors()
    stage_registry()
