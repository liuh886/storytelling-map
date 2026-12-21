import json
from pathlib import Path

from shapely.geometry import mapping


def write_geojson(path: Path, features: list[dict]):
    fc = {"type": "FeatureCollection", "features": features}
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(fc, fh, ensure_ascii=False, separators=(",", ":"))
    print(
        f"[write] {path} ({len(features)} features, {path.stat().st_size / 1024:.1f} KB)"
    )


def feature(geom, properties: dict, fid: str | None = None):
    f = {"type": "Feature", "geometry": mapping(geom), "properties": properties}
    if fid:
        f["id"] = fid
    return f
